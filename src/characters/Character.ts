/** One pooled skinned character, and the severed limbs it sheds. */
import * as THREE from 'three';
import type { FaceFit, CharacterInstance, SeveredLimb, SurfaceImpact, TorsoTrauma, WoundHit } from '../core/contracts';
import { PressedHead, type HeadPress } from './headPress';
import { CavitationTuning, cavityEnvelope, CONTACT_END, RELEASE_PEAK, contactHeight, contactRadius, contactSampleTime, headRingRadius, type CavityHold } from '../gore/cavitation';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { Gore6 } from '../core/gore6';
import { HumanoidBone as H, type GoreRegion, type RigDef } from './rig';
import type { LoadedModel } from './model';
import { BONE_TEXTURE_SIZE, HEAD_GEAR_ABOVE_NECK, BURN_PLAIN, BURN_POINT_GAP, BURN_POINTS, BURN_SPECKS, BURN_SHRINK, BurnPointCode, burnShrinkAmount, burnShrinkLump, CAV_PULSES, CAV_TEXELS, EXTRA_ALL, EXTRA_DRAW, EXTRA_BLOOD_MAP, EXTRA_BURN, EXTRA_CAV, EXTRA_FIRE, EXTRA_INFO, EXTRA_OPEN, EXTRA_PARAMS, EXTRA_REOPEN, EXTRA_TEETH, EXTRA_TEXELS, EXTRA_WEAR, EXTRA_WOUNDS, HISTORY_FIRST, HISTORY_HEAD, fireOpenAt, REGION_OF } from './anatomy/glsl';
import { DevFlags } from '../core/devflags';
import { drynessAt, reopen, saveReopened } from './anatomy/aging';
import type { BloodSurfacePool, WalkMesh } from './anatomy/bloodSurface';
import { WearBook, WearKind, type WearKindId } from './anatomy/wear';
import { ROW, ROW_MASK, writeFacePose, type FacePose } from './anatomy/teeth';
import { internalInjuries } from './anatomy/organCut';
import { detachedOrgans, writeSliceOrgans, type OrganSpan } from './anatomy/sliceOrgans';
import { FacePart, Organ, Part } from './anatomy/build';
import { limbInterior } from './anatomy/limbInterior';
import { brokenFaceGeometry, FACE_GEAR, lensCentre, lensContact, wornFaceGear } from './anatomy/faceGear';
import { Family } from '../gore/damageFamily';
import { ImpactReveal } from './anatomy/impactReveal';
import { HeadTear, type TearLayer } from './anatomy/headTear';
import { fractureHeight } from './anatomy/cranialProfile';
import { BAND_SIDE, type BurntFaceId, MAX_OPENS, newOpenSpec, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenBook, OpenDepth, OpenShape } from './anatomy/open';
import { FracturePose, type FractureStyle } from './anatomy/fracture';
import { clearDecalAnchor } from '../render/Decals';
import { SurfaceWoundBook } from './surfaceWounds';
import { cloneGear, finishPieces } from './plateStress';
import { islandDistance, islandSpec, type Island } from './anatomy/islandShape';
import { captureEdges, restoreEdges, settleEdges, stepEdges } from './anatomy/looseMaterial';
import { fitTears, needsSectionFit } from './anatomy/tears';
import { fitFlesh, fleshDue, newFleshFit } from './anatomy/flesh';
import { oldCutDepth } from './anatomy/cutHistory';
import { MAX_WOUNDS, newWoundSpec, STAIN_MARGIN, STAIN_RADII, WOUND_TEXELS, WoundBook, WoundKind, WoundRegion, type WoundKindId } from './anatomy/wounds';
import type { CorpseSnapshot, FarBuffers } from '../gore/far';
import { createAnimator, type PooledAnimation } from './animation/index';
import { insideBodies } from './insideCap';
import type { ArchetypeDef } from './archetypes';
import { charredVariant, FIRE_REACH, unburntVariant } from './material';

/** Char past which the kit a body carries (helmet, gun, pack) is burnt black with it. */
const KIT_CHARS_AT = 0.55;

/**
 * Swaps every mesh under `object` to its burnt material, or back. Which is which is the material's own business
 * (`charredVariant`, `unburntVariant`): nothing is written on the mesh, so a clone of burnt kit is burnt kit that can be
 * unburnt like any other, however it was cloned.
 */
export function charKit(object: THREE.Object3D, on: boolean): void {
  object.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || Array.isArray(mesh.material)) return;
    mesh.material = on ? charredVariant(mesh.material) : unburntVariant(mesh.material);
  });
}

/** Near-zero rather than zero, so decomposing a collapsed bone's matrix stays finite. */
export const COLLAPSED = 1e-5;

/** `n` identity 4x4 matrices back to back, cached by count. */
const identityCache = new Map<number, Float32Array>();
function identities(n: number): Float32Array {
  let m = identityCache.get(n);
  if (!m) {
    m = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) m[i * 16] = m[i * 16 + 5] = m[i * 16 + 10] = m[i * 16 + 15] = 1;
    identityCache.set(n, m);
  }
  return m;
}

export interface ArchetypeData {
  id: string;
  def: ArchetypeDef;
  rig: RigDef;
  model: LoadedModel;
  material: THREE.Material;
  /** The same skin with wound decals/wear/scorch, without fragment `discard` so Early-Z/HSR stays enabled. */
  woundMaterial: THREE.Material;
  /** The same skin with cutout holes (`OP2_WOUND_DISCARD`), only used when `book.open > 0`. */
  woundDiscardMaterial: THREE.Material;
  /** Vertex-colour material for the far LOD. */
  farMaterial: THREE.Material;
  farWoundMaterial?: THREE.Material;
  /** Provided by the library so checking for flesh never builds a mesh just to test for null. */
  fleshy?: boolean;
  /** What is under the skin, shared by every body of this archetype. Null for machines, which get dents. */
  interior: THREE.BufferGeometry | null;
  /** The same at the next level of detail, about a third of the triangles. Without one nothing under the skin is drawn there. */
  interiorFar?: THREE.BufferGeometry | null;
  /** Each limb segment's flesh radius by humanoid bone (anatomy/build.ts, `measureBody`): how thick a limb is where it is stripped. */
  flesh?: Float32Array | null;
  readonly volumes?: readonly import('./anatomy/volumeShape').VolumeShape[];
  /** Surface-walking topology for Overgrowth-style dynamic blood dripping (null for machines or UV-less models). */
  walkMesh?: WalkMesh | null;
  /** Shared pooled DataArrayTexture for dynamic character blood stains. */
  bloodPool?: BloodSurfacePool;
  interiorMaterial: THREE.Material | null;
  /** The solid edges of whatever has been opened (anatomy/flesh, gore 13). */
  fleshMaterial?: THREE.Material | null;
  /** The same, for what hangs off them (gore/flaps.ts). */
  flapMaterial?: THREE.Material | null;
  /** The inside of an opened body's skin, which is also what it casts its shadow with. */
  backingMaterial: THREE.Material | null;
  /** World clock, read lazily so blood keeps soaking into bodies at rest. */
  time: { elapsed: number; slowmo?: number };
  /** Skeleton bone count, rig bones plus cap bones. */
  boneCount: number;
  /** Rig bones in bind position, shared. Offsets are the rest transforms. */
  bindInverses: THREE.Matrix4[];
  bindPositions: THREE.Vector3[];
  children: number[][];
  acquireLimb(): SeveredPart;
}

const hasFlesh = (a: ArchetypeData): boolean => a.fleshy ?? !!a.interior;

const protoSkeletonUpdate = THREE.Skeleton.prototype.update;

/** Fast checksum of world-space bone transforms so duplicate same-frame or stationary skeleton.update() calls are skipped. */
function poseSum(bones: readonly THREE.Bone[]): number {
  let sum = 0;
  for (let i = 0; i < bones.length; i++) {
    const e = bones[i]!.matrixWorld.elements;
    sum += e[0]! + e[1]! + e[5]! + e[6]! + e[10]! + e[12]! + e[13]! + e[14]!;
  }
  return sum;
}

/** Reusable buffer for Character.bakeFar(). */
const _wornProps: THREE.Object3D[] = [];
const SURFACE_EPS = 1e-4;
const BODY_SOAK_SECONDS = 3;
const X_AXIS = new THREE.Vector3(1, 0, 0);

function makeBones(a: ArchetypeData): THREE.Bone[] {
  const out: THREE.Bone[] = [];
  const skel = a.model.meta.skeleton;
  for (let i = 0; i < skel.length; i++) {
    const b = new THREE.Bone();
    b.name = skel[i]!.name;
    const p = skel[i]!.parent;
    const pos = a.bindPositions[i]!;
    if (p >= 0) b.position.copy(pos).sub(a.bindPositions[p]!);
    else b.position.copy(pos);
    out.push(b);
  }
  return out;
}

/** Replaces three's texture with one that has room for per-instance surface state after the matrices. */
function makeSkeleton(bones: THREE.Bone[], inverses: THREE.Matrix4[]): { skeleton: THREE.Skeleton; extras: number } {
  const skeleton = new THREE.Skeleton(bones, inverses);
  const size = BONE_TEXTURE_SIZE;
  if (bones.length * 4 + EXTRA_DRAW > size * size) throw new Error(`${bones.length} bones leave no room for the wounds`);
  const data = new Float32Array(size * size * 4);
  data.set(skeleton.boneMatrices!);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  skeleton.boneMatrices = data;
  skeleton.boneTexture = tex;
  return { skeleton, extras: bones.length * 16 };
}

const v = new THREE.Vector3();
const q = new THREE.Quaternion();
const s = new THREE.Vector3();
const m = new THREE.Matrix4();
const n = new THREE.Vector3();
const u = new THREE.Vector3();
const spec = newWoundSpec();
const openSpec = newOpenSpec();

/** The bone below each limb segment that can be stripped to the bone, by humanoid bone: the band runs along the line between them. */
const SEGMENT_END: Partial<Record<number, number>> = {
  [H.upperArmL]: H.foreArmL, [H.foreArmL]: H.handL, [H.upperArmR]: H.foreArmR, [H.foreArmR]: H.handR,
  [H.thighL]: H.shinL, [H.shinL]: H.footL, [H.thighR]: H.shinR, [H.shinR]: H.footR,
};

/** A world point on `bone` in the body's bind space, in `v`: world to bone local, then one add (bind rotations are identity). */
function toBind(a: ArchetypeData, bone: THREE.Bone, boneIndex: number, point: THREE.Vector3): void {
  bone.updateWorldMatrix(true, false);
  m.copy(bone.matrixWorld).invert();
  v.copy(point).applyMatrix4(m).add(a.bindPositions[boneIndex]!);
}

/**
 * Opens the skin of a body (gore overhaul 2, stage 1; anatomy/open.ts): what the three calls on a body and on a loose
 * limb share. Nothing on a machine, on anything that is not a humanoid, or with the layer switched off (`?underskin=0`).
 */
function placeOpening(a: ArchetypeData, book: OpenBook, bone: THREE.Bone | undefined, boneIndex: number, shape: number, point: THREE.Vector3, dir: THREE.Vector3 | null, size: number, depth: number, char: number, ragged: number, reveal?: ImpactReveal, tag = 0, travel?: number): boolean {
  if (!bone || !hasFlesh(a) || a.def.rig !== 'humanoid' || !DevFlags.underSkin) return false;
  toBind(a, bone, boneIndex, point);
  const o = openSpec;
  o.depth = depth; o.char = char; o.ragged = ragged; o.tag = tag;
  const end = SEGMENT_END[boneIndex];
  if (shape === OpenShape.band && end !== undefined && a.flesh) {
    // A band right round the limb: its middle on the bone's own line, nearest the point, kept off the joints at each
    // end, and its ends square to the bone.
    const from = a.bindPositions[boneIndex]!, to = a.bindPositions[end]!;
    u.copy(to).sub(from);
    const length = u.length();
    u.divideScalar(length || 1);
    const half = Math.min(size, length * 0.36);
    const along = Math.min(Math.max(n.copy(v).sub(from).dot(u), half + length * 0.1), length - half - length * 0.1);
    o.shape = OpenShape.band;
    o.cx = from.x + u.x * along; o.cy = from.y + u.y * along; o.cz = from.z + u.z * along;
    o.hx = u.x * half; o.hy = u.y * half; o.hz = u.z * half;
    o.radius = a.flesh[boneIndex]!;
    v.set(o.cx, o.cy, o.cz);
    o.regions = woundRegions(a, boneIndex, half);
    book.add(o);
    return true;
  }
  o.cx = v.x; o.cy = v.y; o.cz = v.z;
  o.radius = size;
  if (shape === OpenShape.bore && dir) {
    // A tunnel along the shot's line, from outside where it went in to past the far side of the body. It starts 14 cm
    // out (stage 2b; stage 1 had 6): the point is on the hit capsule, and gear baked into the skin (a Trooper's pack)
    // stands farther out than that.
    n.copy(dir).transformDirection(m);
    const lead = 0.14;
    // A finite channel has a closed end. The shader keeps both the opening and the interior cut inside this segment.
    const reach = travel === undefined
      ? Math.min(0.58, (a.rig.bones[boneIndex]!.hit?.radius ?? 0.1) * 2 + 0.12 + lead - 0.06)
      : lead + travel;
    o.shape = travel === undefined ? OpenShape.bore : OpenShape.channel;
    o.hx = n.x * reach * 0.5; o.hy = n.y * reach * 0.5; o.hz = n.z * reach * 0.5;
    o.cx += n.x * (reach * 0.5 - lead); o.cy += n.y * (reach * 0.5 - lead); o.cz += n.z * (reach * 0.5 - lead);
  } else {
    // A bite out of the body at the point, as deep as it is wide: its line runs in towards the bone under it (a limb's
    // own, or the trunk's middle at that height).
    o.shape = OpenShape.patch;
    const from = a.bindPositions[boneIndex]!;
    if (end !== undefined) {
      u.copy(a.bindPositions[end]!).sub(from);
      const t = Math.min(1, Math.max(0, n.copy(v).sub(from).dot(u) / (u.lengthSq() || 1)));
      n.copy(from).addScaledVector(u, t).sub(v);
    } else if (boneIndex <= H.head) n.set(-v.x, 0, from.z - v.z);
    else n.copy(from).sub(v);
    if (n.lengthSq() < 1e-6) n.set(0, 0, -1);
    n.normalize().multiplyScalar(size * 0.5);
    o.hx = n.x; o.hy = n.y; o.hz = n.z;
  }
  o.regions = woundRegions(a, boneIndex, size);
  const slot = book.add(o);
  if (reveal?.realtime) reveal.bodyOpening(slot, !tag && a.rig.bones[boneIndex]!.region !== 'head');
  return true;
}

/** Which parts of the rig a wound on `bone` can touch. A wound at a shoulder or a hip reaches across the joint. */
function woundRegions(a: ArchetypeData, bone: number, radius: number): number {
  if (a.def.rig !== 'humanoid') return WoundRegion.all;
  const near = (joint: number) => v.distanceTo(a.bindPositions[joint]!) < radius + 0.07 * a.def.proportions.scale;
  if (bone <= H.head) {
    let bits: number = WoundRegion.trunk;
    if (near(H.upperArmL)) bits |= WoundRegion.armL;
    if (near(H.upperArmR)) bits |= WoundRegion.armR;
    if (near(H.thighL)) bits |= WoundRegion.legL;
    if (near(H.thighR)) bits |= WoundRegion.legR;
    return bits;
  }
  const own = bone <= H.handL ? WoundRegion.armL : bone <= H.handR ? WoundRegion.armR : bone <= H.footL ? WoundRegion.legL : WoundRegion.legR;
  const root = bone <= H.handL ? H.upperArmL : bone <= H.handR ? H.upperArmR : bone <= H.footL ? H.thighL : H.thighR;
  return near(root) ? own | WoundRegion.trunk : own;
}

/** Puts a wound given in world space into a body's bind space. `v` is left on its centre. */
function placeWound(a: ArchetypeData, book: SurfaceWoundBook, bone: THREE.Bone, boneIndex: number, hit: WoundHit, close = true): void {
  // World to bone local, then bone local to bind space: bind rotations are identity, so that is one add.
  const surface = DevFlags.preciseHits && hit.surface?.part === -1 ? hit.surface : undefined;
  if (surface) {
    v.copy(surface.point);
    n.copy(surface.normal).negate();
    if (hit.family) {
      bone.updateWorldMatrix(true, false);
      m.copy(bone.matrixWorld).invert();
    }
  } else {
    bone.updateWorldMatrix(true, false);
    m.copy(bone.matrixWorld).invert();
    v.copy(hit.point).applyMatrix4(m).add(a.bindPositions[boneIndex]!);
    n.copy(hit.dir).transformDirection(m);
  }
  spec.kind = (!hasFlesh(a) && hit.kind !== WoundKind.burn && hit.kind !== WoundKind.graze && hit.kind !== WoundKind.sear ? WoundKind.dent : hit.kind) as WoundKindId;
  spec.nx = n.x; spec.ny = n.y; spec.nz = n.z;
  spec.radius = hit.radius;
  spec.depth = hit.depth;
  spec.ragged = hit.ragged;
  spec.reach = hit.reach ?? 0;
  spec.regions = surface?.mask ?? woundRegions(a, boneIndex, hit.radius);
  const def = a.rig.bones[boneIndex]!;
  // An extra flag above the five region bits. Still visible wherever the trunk mask applies.
  if (a.def.rig === 'humanoid' && boneIndex === H.head) spec.regions |= WoundRegion.cranial;
  const boneLimit = (def.hit?.radius ?? 0.06) * (def.region === 'head' ? 0.8 : 1.5);
  spec.limit = hit.maxRadius !== undefined ? Math.min(boneLimit, hit.maxRadius) : boneLimit;
  if (hit.channel && spec.kind === WoundKind.exit) {
    // A round exit has no slot. Its three spare components locate the entry for the interior shader.
    u.copy(hit.channel);
    if (!surface) u.transformDirection(m).multiplyScalar(hit.channel.length());
    spec.hx = u.x; spec.hy = u.y; spec.hz = u.z;
    spec.regions |= WoundRegion.channel;
  } else if (hit.along && hit.length) {
    // Square to the axis, so the slot's two ends lie in one plane across the body.
    u.copy(hit.along).transformDirection(m).addScaledVector(n, -u.dot(n)).normalize().multiplyScalar(hit.length);
    spec.hx = u.x; spec.hy = u.y; spec.hz = u.z;
  } else {
    spec.hx = spec.hy = spec.hz = 0;
  }
  spec.cx = v.x; spec.cy = v.y; spec.cz = v.z;
  const travel = hit.family ? u.copy(hit.along ?? hit.travel ?? hit.dir).transformDirection(m) : undefined;
  book.add(spec, surface !== undefined, boneIndex, hit.family, a.time.elapsed, travel, close, hit.traverse);
  if (hit.boreDepth || hit.kind === WoundKind.exit) book.projectile(hit);
}

/** Baked packs that ride on the chest bone (`shedPack`). */
const PACKS: ReadonlySet<string> = new Set(['eliteDrum', 'eliteRocketPack', 'eliteTanks']);

interface AttachedProp {
  bone: number;
  object: THREE.Object3D;
  /** Taken off at reset: a partial head's stand-in, not something he spawns with. */
  untilReset: boolean;
}

/** A wound that takes nothing away, for callers that only know where it is. */
const paintDir = new THREE.Vector3();
const paint: WoundHit = { kind: WoundKind.graze, bone: 0, point: paintDir, dir: paintDir, radius: 0.05, depth: 0.03, ragged: 0.5 };

/** Past this LOD a body is too far off for anything but paint. */
export const FAR_LOD = 2;

/** Baked LOD geometry arrays for attached prop meshes, kept out of `userData` so Three's JSON clone never touches them. */
export const propLodsMap = new WeakMap<THREE.Object3D, readonly THREE.BufferGeometry[]>();

/** Optional far-batch geometry resolver for procedural props (e.g. gore stumps) whose detail mesh exceeds FarTuning's slot budget. */
export type FarPropResolver = (mesh: THREE.Mesh) => THREE.BufferGeometry | null;
const farPropResolvers: FarPropResolver[] = [];

export function registerFarPropGeometry(resolver: FarPropResolver): void {
  if (!farPropResolvers.includes(resolver)) farPropResolvers.push(resolver);
}

export function farGeometryFor(mesh: THREE.Mesh): THREE.BufferGeometry {
  for (let i = 0; i < farPropResolvers.length; i++) {
    const g = farPropResolvers[i]!(mesh);
    if (g) return g;
  }
  return mesh.geometry;
}

/**
 * From this LOD on, nothing under the skin is drawn: the far level, which paints what is open on the skin instead. The
 * level before it draws the inner body's own lower level of detail (`ArchetypeData.interiorFar`); an archetype without
 * one (the old inner body, `?underskin=0`) stops a level sooner, as it always did.
 */
const insideLod = (a: ArchetypeData): number => (a.interiorFar ? FAR_LOD : 1);

/** A wound this wide shows enough of what is under it (ribs, a lung) to be worth the full inner body. */
const WIDE_WOUND = 0.045;

/**
 * Reserve full anatomy for nearby open bodies, including facial wounds and exit holes.
 * The global ranking and distance limits still apply.
 */
function needsFullInside(opens: OpenBook, book: WoundBook): boolean {
  if (opens.needsFullInside || book.showsHeadInterior) return true;
  for (let i = 0; i < book.count; i++) if (book.kind(i) === WoundKind.crater && book.radius(i) >= WIDE_WOUND) return true;
  return false;
}

function insideGeometry(a: ArchetypeData, lod: number, opens: OpenBook, book: WoundBook, full = true): THREE.BufferGeometry {
  // Both levels are lazy. A first wound needs only the level that will actually draw.
  if (lod < 1 && full && needsFullInside(opens, book)) return a.interior!;
  return a.interiorFar ?? a.interior!;
}

function makeInside(a: ArchetypeData, skeleton: THREE.Skeleton, geometry: THREE.BufferGeometry): THREE.SkinnedMesh {
  const inside = new THREE.SkinnedMesh(geometry, a.interiorMaterial!);
  // After the skin, so the depth test throws away almost every pixel of it before any shading runs.
  inside.renderOrder = 1;
  inside.castShadow = false;
  inside.receiveShadow = true;
  inside.bind(skeleton, new THREE.Matrix4());
  return inside;
}

function makeBacking(a: ArchetypeData, geometry: THREE.BufferGeometry, skeleton: THREE.Skeleton): THREE.SkinnedMesh {
  const backing = new THREE.SkinnedMesh(geometry, a.backingMaterial!);
  backing.renderOrder = 1;
  backing.castShadow = true;
  backing.receiveShadow = false;
  backing.bind(skeleton, new THREE.Matrix4());
  return backing;
}

const NOTHING = { verts: 0, indices: 0 } as const;

/** A wear book's own count, set aside: the texels it describes are kept with the rest of the surface. */
function copyWear(from: WearBook): WearBook {
  const keep = new WearBook(new Float32Array(0), 0, () => {});
  keep.adopt(from);
  return keep;
}
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/**
 * What fire leaves of the flesh and bone it bares, as a baked body's vertex colour (bytes, before the shader's lift):
 * the skin shader's SKIN_GONE at `sChar` 0.95, worked back through its curve. Keep in step with it.
 */
const FAR_COOKED = [32, 20, 17] as const;
const FAR_COOKED_BONE = [118, 108, 90] as const;
let farLive = new Uint8Array(4096);
let farUsed = new Uint8Array(4096);
let farSlot = new Int32Array(4096);
const farE = new Float64Array(12);
const farTables = new WeakMap<THREE.BufferGeometry, { verts: Uint32Array; index: Uint32Array }>();

/** The vertices a level of detail's triangles use, and its triangles numbered within them: worked out once a geometry. */
function farTable(geometry: THREE.BufferGeometry): { verts: Uint32Array; index: Uint32Array } {
  let t = farTables.get(geometry);
  if (t) return t;
  const src = geometry.index!.array;
  const local = new Map<number, number>();
  const index = new Uint32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const v = src[i]!;
    let k = local.get(v);
    if (k === undefined) local.set(v, (k = local.size));
    index[i] = k;
  }
  t = { verts: Uint32Array.from(local.keys()), index };
  farTables.set(geometry, t);
  return t;
}

const propV = new THREE.Vector3();
const propN = new THREE.Matrix3();
const propColor = new THREE.Color();
const propTint = new THREE.Color();
const WHITE = new THREE.Color(1, 1, 1);

/**
 * One plain mesh (a rifle, a helmet, a plate, a stand-in head) written into the far batch where it hangs. A baked model
 * brings its own vertex colours; anything else is painted its material's colour.
 */
function bakeProp(mesh: THREE.Mesh, out: FarBuffers, vertex: number, index: number, maxVerts: number, maxIndices: number, burn: number): { verts: number; indices: number } {
  const g = farGeometryFor(mesh);
  const pos = g.getAttribute('position');
  if (!pos) return NOTHING;
  const idx = g.getIndex();
  const n = pos.count;
  const count = idx ? idx.count : n;
  if (n > maxVerts || count > maxIndices) return NOTHING;
  const nor = g.getAttribute('normal');
  const col = g.getAttribute('aColor');
  // A plain three mesh with vertex colours (an armour plate): linear, where the models' own are stored as they are seen.
  const plain = col ? null : g.getAttribute('color');
  const mat = g.getAttribute('aMat');
  const material = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
  propColor.set(material?.color ?? 0x808080).convertLinearToSRGB();
  const world = mesh.matrixWorld;
  const flipped = world.determinant() < 0;
  propN.getNormalMatrix(world);
  const dark = 1 - burn * 0.85;
  for (let i = 0; i < n; i++) {
    propV.fromBufferAttribute(pos, i).applyMatrix4(world);
    const v = (vertex + i) * 3;
    out.position[v] = propV.x; out.position[v + 1] = propV.y; out.position[v + 2] = propV.z;
    const c = (vertex + i) * 4;
    if (nor) propV.fromBufferAttribute(nor, i).applyMatrix3(propN).normalize();
    else propV.set(0, 1, 0);
    out.normal[c] = propV.x * 127; out.normal[c + 1] = propV.y * 127; out.normal[c + 2] = propV.z * 127; out.normal[c + 3] = 0;
    if (col) {
      out.color[c] = col.getX(i) * 255 * dark; out.color[c + 1] = col.getY(i) * 255 * dark; out.color[c + 2] = col.getZ(i) * 255 * dark; out.color[c + 3] = col.getW(i) * 255;
    } else if (plain) {
      propTint.setRGB(plain.getX(i), plain.getY(i), plain.getZ(i)).multiply(material?.color ?? WHITE).convertLinearToSRGB();
      out.color[c] = propTint.r * 255 * dark; out.color[c + 1] = propTint.g * 255 * dark; out.color[c + 2] = propTint.b * 255 * dark; out.color[c + 3] = 255;
    } else {
      out.color[c] = propColor.r * 255 * dark; out.color[c + 1] = propColor.g * 255 * dark; out.color[c + 2] = propColor.b * 255 * dark; out.color[c + 3] = 255;
    }
    if (mat) {
      out.mat[c] = mat.getX(i) * 255; out.mat[c + 1] = mat.getY(i) * 255; out.mat[c + 2] = mat.getZ(i) * 255; out.mat[c + 3] = mat.getW(i) * 255;
    } else {
      out.mat[c] = (material?.roughness ?? 0.7) * 255; out.mat[c + 1] = (material?.metalness ?? 0) * 255; out.mat[c + 2] = 0; out.mat[c + 3] = 0;
    }
  }
  if (flipped) {
    for (let i = 0; i < count; i += 3) {
      out.index[index + i] = vertex + (idx ? idx.getX(i) : i);
      out.index[index + i + 1] = vertex + (idx ? idx.getX(i + 2) : i + 2);
      out.index[index + i + 2] = vertex + (idx ? idx.getX(i + 1) : i + 1);
    }
  } else {
    for (let i = 0; i < count; i++) out.index[index + i] = vertex + (idx ? idx.getX(i) : i);
  }
  return { verts: n, indices: count };
}

/** What `bakeSkin` needs of a skinned body, or of a piece cut from one. */
interface FarSkin {
  a: ArchetypeData;
  /** The skeleton's matrices, worked out for the pose it lies in. */
  bm: Float32Array;
  /** Its texture's own array, and where the texels after the bones start. */
  data: Float32Array;
  extras: number;
  /** Wounds in its book. */
  wounds: number;
  /** Drawn with the caps that close a cut. */
  caps: boolean;
  /** Is this bone folded away (a limb that has gone, a cap not in use)? */
  gone(bone: number): boolean;
}

const NOTHING_BAKED = { verts: 0, indices: 0, burn: 0 } as const;

interface InteriorSliceTable {
  verts: Uint32Array;
  index: Uint32Array;
}
const interiorTables = new WeakMap<THREE.BufferGeometry, InteriorSliceTable>();
let intLive = new Uint8Array(0);
let intSlot = new Int32Array(0);
let intKeep = new Uint32Array(0);

function interiorSliceTable(srcGeo: THREE.BufferGeometry): InteriorSliceTable | null {
  let table = interiorTables.get(srcGeo);
  if (table) return table;
  const tintAttr = srcGeo.getAttribute('aTint') as THREE.BufferAttribute | undefined;
  const idxAttr = srcGeo.getIndex();
  if (!tintAttr || !idxAttr) return null;
  const tint = tintAttr.array as Uint8Array;
  const n = tintAttr.count;
  const map = new Int32Array(n).fill(-1);
  const vertsList: number[] = [];
  for (let i = 0; i < n; i++) {
    const part = tint[i * 4 + 3]! & 7;
    if (part === Part.muscle || part === Part.shard) continue;
    map[i] = vertsList.length;
    vertsList.push(i);
  }
  const srcIdx = idxAttr.array;
  const idxLen = idxAttr.count;
  const tris: number[] = [];
  for (let i = 0; i < idxLen; i += 3) {
    const a = map[srcIdx[i]!]!;
    const b = map[srcIdx[i + 1]!]!;
    const c = map[srcIdx[i + 2]!]!;
    if (a >= 0 && b >= 0 && c >= 0) tris.push(a, b, c);
  }
  table = { verts: Uint32Array.from(vertsList), index: Uint32Array.from(tris) };
  interiorTables.set(srcGeo, table);
  return table;
}

/**
 * A skinned body or piece as it lies, at its coarsest level of detail, written into the far batch's arrays (gore/far.ts):
 * world positions and normals, and its colour with what the skin shader would have drawn from its texels painted into the
 * vertices, since what is baked has no texels: blood, the stain and the dark of each wound, char, skin gone by wear and by
 * fire. Only the vertices it still has are written. Returns how many of each, and its char for what hangs on it.
 */
function bakeSkin(s: FarSkin, out: FarBuffers, vertex: number, index: number, maxVerts: number, maxIndices: number): { verts: number; indices: number; burn: number } {
  const model = s.a.model;
  const set = s.caps ? model.lodsWithCaps : model.lods;
  const base = set[Math.min(FAR_LOD, set.length - 1)]!;
  const gear = s.data[s.extras + EXTRA_FIRE * 4 + 6]! & FACE_GEAR;
  const fit: FaceFit | undefined = gear && s.a.interiorFar ? s.a.interiorFar.userData.face : undefined;
  const skin = fit ? brokenFaceGeometry(model, base, fit, gear) : base;
  const far = farTable(skin);
  const A = model.attributes;
  const src = skin.getAttribute('position').array as Float32Array;
  const nrm = skin.getAttribute('normal').array as Int8Array;
  const col = skin.getAttribute('aColor').array as Uint8Array;
  const mat = skin.getAttribute('aMat').array as Uint8Array;
  const si = A.skinIndex!.array as Uint8Array;
  const sw = A.skinWeight!.array as Uint8Array;
  const bm = s.bm;
  const d = s.data;
  const params = s.extras + EXTRA_PARAMS * 4;
  const fleshy = hasFlesh(s.a);
  const wet = fleshy ? Math.min(1, d[params]!) : 0;
  const burn = Math.min(1, Math.max(0, d[params + 2]!));
  // Where the fire caught and how far it has burnt through the skin, and whether any limb is worn: all three are the
  // skin shader's to draw from texels, and painted here as its far level draws them (material.ts, OP2_FAR).
  const fire = s.extras + EXTRA_FIRE * 4;
  const fx = d[fire]!, fy = d[fire + 1]!, fz = d[fire + 2]!;
  const caught = d[fire + 3]! > 0.5;
  const eaten = fleshy ? d[fire + 5]! : 0;
  // Burnt flesh shrinks, as the skin's vertex stage pulls it in (anatomy/glsl.ts, BURN_SHRINK_VERTEX).
  const shrink = DevFlags.burnLook && d[params + 2]! <= 1 ? burnShrinkAmount(eaten) : 0;
  const dry = Math.min(1, Math.max(0, d[fire + 7]!));
  const worn = fleshy && d[s.extras + EXTRA_INFO * 4 + 3]! > 0;
  const wearAt = s.extras + EXTRA_WEAR * 4;
  const bmLayer = fleshy && s.a.bloodPool && A.uv ? (d[s.extras + EXTRA_BLOOD_MAP * 4]! | 0) - 1 : -1;
  const uvArr = bmLayer >= 0 ? (A.uv!.array as Uint16Array | Float32Array) : null;
  const uvScale = uvArr instanceof Uint16Array ? 1 / 65535 : 1;
  const wounds = fleshy ? s.wounds : 0;
  const w0 = s.extras + EXTRA_WOUNDS * 4;
  // Where the skin is open (anatomy/open.ts): painted, and a stripped band drawn in to the bone, as the far level has it.
  const open0 = s.extras + EXTRA_OPEN * 4;
  const opens = fleshy && DevFlags.underSkin ? Math.min(Math.round(d[open0]!), MAX_OPENS) : 0;
  const retained = Gore6.history && DevFlags.underSkin && wounds === MAX_WOUNDS &&
    d.length === BONE_TEXTURE_SIZE ** 2 * 4 && s.extras + EXTRA_DRAW * 4 <= HISTORY_FIRST * 4 &&
    d[HISTORY_HEAD * 4 + 3]! > 0;
  // Fire's opening, from where it caught and every burn point (anatomy/glsl.ts, `fireOpenAt`).
  const fireOpens = fleshy && DevFlags.underSkin && (d[open0 + 1]! > 0.004 || d[s.extras + EXTRA_BURN * 4 + 1]! > 0);
  const n = far.verts.length;
  const live = farLive.length >= n ? farLive : (farLive = new Uint8Array(n));
  const e = farE;
  // Which vertices are on the body still (not folded away with a lost limb), which triangles those leave, and so which
  // vertices are drawn at all: only those are written, packed, so a limb takes a limb's room and not a body's.
  const tri = far.index;
  const used = farUsed.length >= n ? farUsed : (farUsed = new Uint8Array(n));
  const slot = farSlot.length >= n ? farSlot : (farSlot = new Int32Array(n));
  for (let k = 0; k < n; k++) {
    const i = far.verts[k]!;
    let collapsed = 0;
    for (let j = 0; j < 4; j++) {
      const w = sw[i * 4 + j]!;
      if (w !== 0 && s.gone(si[i * 4 + j]!)) collapsed += w / 255;
    }
    live[k] = collapsed < 0.5 ? 1 : 0;
    used[k] = 0;
  }
  let indices = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]!, b = tri[t + 1]!, c = tri[t + 2]!;
    if (!live[a] || !live[b] || !live[c]) continue;
    used[a] = used[b] = used[c] = 1;
    indices += 3;
  }
  let verts = 0;
  for (let k = 0; k < n; k++) if (used[k]) slot[k] = verts++;
  if (verts > maxVerts || indices > maxIndices) return NOTHING_BAKED;
  for (let k = 0; k < n; k++) {
    if (!used[k]) continue;
    const i = far.verts[k]!;
    e.fill(0);
    for (let j = 0; j < 4; j++) {
      const w = sw[i * 4 + j]! / 255;
      if (w === 0) continue;
      const b = si[i * 4 + j]!;
      const o = b * 16;
      e[0] += bm[o]! * w; e[1] += bm[o + 1]! * w; e[2] += bm[o + 2]! * w;
      e[3] += bm[o + 4]! * w; e[4] += bm[o + 5]! * w; e[5] += bm[o + 6]! * w;
      e[6] += bm[o + 8]! * w; e[7] += bm[o + 9]! * w; e[8] += bm[o + 10]! * w;
      e[9] += bm[o + 12]! * w; e[10] += bm[o + 13]! * w; e[11] += bm[o + 14]! * w;
    }
    const x = src[i * 3]!, y = src[i * 3 + 1]!, z = src[i * 3 + 2]!;
    const nx = nrm[i * 4]!, ny = nrm[i * 4 + 1]!, nz = nrm[i * 4 + 2]!;
    let sx = x, sy = y, sz = z;
    if (shrink > 0) {
      let pull = 0;
      for (let j = 0; j < 4; j++) {
        const b = si[i * 4 + j]!;
        if (b < BURN_SHRINK.length) pull += BURN_SHRINK[b]! * (sw[i * 4 + j]! / 255);
      }
      pull *= shrink * burnShrinkLump(x, y, z) * (mat[i * 4 + 1]! > 127 ? 0.2 : 1) / (Math.hypot(nx, ny, nz) || 1);
      sx -= nx * pull; sy -= ny * pull; sz -= nz * pull;
    }
    // Openings: how open this vertex is, how charred what shows there is, and a stripped band's pinch.
    let openAt = 0;
    let openChar = 0;
    if (opens > 0 || retained) {
      let top = 0;
      for (let j = 1; j < 4; j++) if (sw[i * 4 + j]! > sw[i * 4 + top]!) top = j;
      const tb = si[i * 4 + top]!;
      const bit = tb <= H.head ? 1 : tb <= H.handL ? 2 : tb <= H.handR ? 4 : tb <= H.footL ? 8 : tb <= H.footR ? 16 : 31;
      if (retained) {
        const edge = oldCutDepth(d, HISTORY_HEAD * 4, bit, x, y, z);
        if (edge > 0) openAt = OpenDepth.skin + Math.min(1, edge / 0.009) * 0.25;
      }
      for (let q = 0; q < opens; q++) {
        const o = open0 + (OPEN_HEAD_TEXELS + q * OPEN_TEXELS) * 4;
        const code = Math.floor(d[o + 11]!);
        if ((code & bit) === 0) continue;
        const dx = x - d[o]!, dy = y - d[o + 1]!, dz = z - d[o + 2]!;
        const hl = Math.hypot(d[o + 4]!, d[o + 5]!, d[o + 6]!);
        const ax = hl > 1e-4 ? d[o + 4]! / hl : 0, ay = hl > 1e-4 ? d[o + 5]! / hl : 1, az = hl > 1e-4 ? d[o + 6]! / hl : 0;
        const along = hl > 1e-4 ? dx * ax + dy * ay + dz * az : 0;
        const band = code >> 5 === OpenShape.band;
        const t = band ? along : Math.min(hl, Math.max(-hl, along));
        const rx = dx - ax * t, ry = dy - ay * t, rz = dz - az * t;
        const rl = Math.hypot(rx, ry, rz);
        const r = d[o + 7]!;
        if ((code >> 5) === OpenShape.island) {
          const inside = islandDistance(d, o, dx, dy, dz);
          if (inside > 0) {
            const amount = OpenDepth.skin + (d[o + 8]! - OpenDepth.skin) * Math.min(1, inside / 0.011);
            if (amount > openAt) { openAt = amount; openChar = 0; }
          }
          continue;
        }
        // The far batch has only skin. Project the missing section onto its
        // break so the silhouette still matches, with exposed tissue colour.
        if ((code >> 5) === OpenShape.section) {
          if (tb !== H.head || dx * dx + dy * dy + dz * dz > r * r) continue;
          const floorAt = fractureHeight(dx, dy, dz, ax, ay, az, r, hl, (d[o + 11]! - code) / 0.99);
          if (along <= floorAt) continue;
          const pull = Math.max(0, (sx - d[o]!) * ax + (sy - d[o + 1]!) * ay + (sz - d[o + 2]!) * az - floorAt);
          sx -= ax * pull; sy -= ay * pull; sz -= az * pull;
          openAt = 1;
          continue;
        }
        const flare = (code >> 5) === OpenShape.channel ? 1 + 0.22 * t / Math.max(hl, 1e-4) : 1;
        const inside = band ? Math.min(hl - Math.abs(along), r * BAND_SIDE - rl) : r * flare - rl;
        if (inside <= 0) continue;
        const depth = d[o + 8]!;
        const deep = Math.min(depth, OpenDepth.skin) + (depth - Math.min(depth, OpenDepth.skin)) * Math.min(1, inside / Math.min(0.04, Math.max(0.012, r * 0.45)));
        if (deep > openAt) { openAt = deep; openChar = d[o + 10]!; }
        if (band && depth > OpenDepth.muscle && rl > r * 0.42) {
          const pull = (rl - r * 0.42) * smooth(0, 0.03, inside) * (mat[i * 4 + 1]! > 127 ? 0.33 : 1) / rl;
          sx -= rx * pull; sy -= ry * pull; sz -= rz * pull;
        }
      }
    }
    const v = (vertex + slot[k]!) * 3;
    out.position[v] = e[0]! * sx + e[3]! * sy + e[6]! * sz + e[9]!;
    out.position[v + 1] = e[1]! * sx + e[4]! * sy + e[7]! * sz + e[10]!;
    out.position[v + 2] = e[2]! * sx + e[5]! * sy + e[8]! * sz + e[11]!;
    const ox = e[0]! * nx + e[3]! * ny + e[6]! * nz;
    const oy = e[1]! * nx + e[4]! * ny + e[7]! * nz;
    const oz = e[2]! * nx + e[5]! * ny + e[8]! * nz;
    const l = 127 / (Math.hypot(ox, oy, oz) || 1);
    const c = (vertex + slot[k]!) * 4;
    out.normal[c] = ox * l; out.normal[c + 1] = oy * l; out.normal[c + 2] = oz * l; out.normal[c + 3] = 0;

    // Blood, in the vertex: how near the nearest wound is (its stain runs out to twice its size and a way down the
    // body), dynamic UV surface stains, and the body's overall wet in patches.
    let stain = 0;
    let hole = 0;
    for (let q = 0; q < wounds; q++) {
      const o = w0 + q * WOUND_TEXELS * 4;
      const wKind = Math.floor(d[o + 11]!) & 7;
      const r = d[o + 7]!;
      const dx = x - d[o]!, dy = y - d[o + 1]!, dz = z - d[o + 2]!;
      // Below the wound counts for more: blood runs down.
      const dist = Math.hypot(dx, dy > 0 ? dy : dy * 0.55, dz);
      // The skin shader's own reach for a stain (`STAIN_RADII`, `STAIN_MARGIN`), and it runs further on a wetter body.
      const headCut = wKind <= WoundKind.crater && (Math.floor(d[o + 11]!) >> 3 & WoundRegion.cranial) !== 0;
      const reach = (headCut ? r * 1.32 + 0.009 : r * STAIN_RADII + STAIN_MARGIN) * (1 + wet * 0.5);
      if (wKind !== WoundKind.sear && wKind !== WoundKind.burn && wKind !== WoundKind.dent && dist < reach) stain = Math.max(stain, 1 - dist / reach);
      if (dist < r) hole = Math.max(hole, 1 - dist / r);
    }
    let mapBlood = 0;
    if (uvArr && s.a.bloodPool) {
      mapBlood = s.a.bloodPool.sampleUv(bmLayer, uvArr[i * 2]! * uvScale, uvArr[i * 2 + 1]! * uvScale)[0] * 0.92;
    }
    // A stain is strong at the wound and thins out; a wet body is only a little darker and redder all over.
    const blood = Math.min(0.95, Math.max(stain * stain * 1.6 + wet * 0.06, mapBlood));
    let r8 = col[i * 4]!, g8 = col[i * 4 + 1]!, b8 = col[i * 4 + 2]!;
    // Dried, it is darker and browner (the skin shader's own drying: a baked body is an old one).
    r8 += (104 - 36 * dry - r8) * blood; g8 += (7 + 3 * dry - g8) * blood; b8 += (9 - b8) * blood;
    // The wound itself is dark and deep.
    r8 += (40 - r8) * hole; g8 += (2 - g8) * hole; b8 += (4 - b8) * hole;
    // Char: all over at once, or walking out from where the fire caught, as the shader's far level has it (its noise
    // there is its middle value, 0.5).
    const from = caught ? Math.min(1, Math.hypot(x - fx, y - fy, z - fz) / FIRE_REACH) : 0.45;
    const charred = burn <= 0.001 ? 0 : smooth(-0.1, 0.08, burn * 1.45 - 0.2 - (caught ? 0.21 + from * 0.72 : 0.5));
    r8 += (16 - r8) * charred; g8 += (13 - g8) * charred; b8 += (12 - b8) * charred;
    // Skin gone (material.ts, SKIN_GONE): how far through it this vertex is, by its limb's wear and by the fire, and
    // whether what shows is raw or cooked.
    let through = -1;
    let cooked = 0;
    if (worn) {
      let amount = 0, kind = 0, own = -1, region = -1;
      for (let j = 0; j < 4; j++) {
        const b = si[i * 4 + j]!;
        const w = sw[i * 4 + j]! / 255;
        if (b >= REGION_OF.length || w <= 0) continue;
        const reg = REGION_OF[b]!;
        if (reg < 0) continue;
        const v = d[wearAt + (reg >> 2) * 4 + (reg & 3)]!;
        const kd = Math.floor(v * 0.5);
        if (kd === WearKind.burn) continue;
        const a = (v - kd * 2) * smooth(0.04, 0.3, w);
        if (a > amount) { amount = a; kind = kd; own = b; region = reg; }
      }
      if (amount > 0.01) {
        let parent = 0;
        for (let j = 0; j < 4; j++) {
          const b = si[i * 4 + j]!;
          if (b < REGION_OF.length && b < own && REGION_OF[b] !== region) parent += sw[i * 4 + j]! / 255;
        }
        through = amount * 0.9 + smooth(0.08, 0.42, parent) * smooth(0.5, 1, amount) * 0.4 - 0.42;
        cooked = kind === WearKind.strip ? 0.5 : 0;
      }
    }
    if (eaten > 0.004 && mat[i * 4 + 1]! <= 127) {
      const depth = (eaten * 0.8 - from * 0.4 - 0.35) * 1.3;
      if (depth > through) { through = depth; cooked = 0.95; }
    }
    // Skin open (material.ts, OPEN_DRIVER, as it paints where no hole can be cut): muscle, then bone; fire's is charred.
    // Plate does not burn open, but for a skull-faced body's face gear (anatomy/glsl.ts, `op2FirePlate`).
    if (fireOpens && (mat[i * 4 + 1]! <= 127 || (DevFlags.burnAway && d[open0 + 2]! < 0.5 && y > d[open0 + 3]! + HEAD_GEAR_ABOVE_NECK))) {
      // The burnt face that keeps its mask (anatomy/open.ts, `BurntFace`) is in it: the head's skin does not burn open.
      const fo = fireOpenAt(d, s.extras, x, y, z);
      if (fo > openAt) { openAt = fo; openChar = 1; }
    }
    if (openAt > OpenDepth.skin) {
      const depth = 0.11 + (0.64 - 0.11) * smooth(OpenDepth.skin, OpenDepth.muscle + 0.12, openAt);
      if (depth > through) { through = depth; cooked = openChar; }
    }
    let gone = 0;
    if (through > -0.1) {
      const bruise = smooth(-0.1, 0, through) * 0.72;
      r8 += (48 - r8) * bruise; g8 += (17 - g8) * bruise; b8 += (23 - b8) * bruise;
      gone = smooth(0, 0.028, through);
      const meat = smooth(0.12, 0.24, through) * 0.5;
      const bone = smooth(0.5, 0.57, through);
      // Raw muscle, darker deep in, then bone with blood on it; cooked, the same gone dark and dry.
      let ur = 86 + (59 - 86) * meat, ug = 24 + (21 - 24) * meat, ub = 24 + (21 - 24) * meat;
      ur += (133 - ur) * bone; ug += (123 - ug) * bone; ub += (111 - ub) * bone;
      const dark = cooked * (1 - bone * 0.45);
      ur += (FAR_COOKED[0] + (FAR_COOKED_BONE[0] - FAR_COOKED[0]) * bone - ur) * dark;
      ug += (FAR_COOKED[1] + (FAR_COOKED_BONE[1] - FAR_COOKED[1]) * bone - ug) * dark;
      ub += (FAR_COOKED[2] + (FAR_COOKED_BONE[2] - FAR_COOKED[2]) * bone - ub) * dark;
      r8 += (ur - r8) * gone; g8 += (ug - g8) * gone; b8 += (ub - b8) * gone;
    }
    out.color[c] = r8; out.color[c + 1] = g8; out.color[c + 2] = b8; out.color[c + 3] = col[i * 4 + 3]!;
    // Wet blood shines, char does not; bloodied metal is no longer bare metal; bared flesh is wet unless it is cooked.
    const rough = mat[i * 4]!;
    if (Gore4.aging) out.normal[c + 3] = Math.round(127 * blood * (1 - hole) * (1 - charred) * (1 - gone));
    const bloodRough = Gore4.aging ? 70 + 88 * dry * (1 - hole) : 70;
    const dull = rough + (bloodRough - rough) * blood * (1 - charred) + (235 - rough) * charred;
    out.mat[c] = dull + ((cooked > 0.5 ? 150 : 80) - dull) * gone;
    out.mat[c + 1] = mat[i * 4 + 1]! * (1 - Math.max(blood, charred, gone));
    out.mat[c + 2] = mat[i * 4 + 2]! * (1 - Math.max(charred, gone));
    out.mat[c + 3] = mat[i * 4 + 3]!;
  }
  let at = index;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t]!, b = tri[t + 1]!, c = tri[t + 2]!;
    if (!live[a] || !live[b] || !live[c]) continue;
    out.index[at] = vertex + slot[a]!;
    out.index[at + 1] = vertex + slot[b]!;
    out.index[at + 2] = vertex + slot[c]!;
    at += 3;
  }
  return { verts, indices, burn };
}

/** What a body or a piece wears and carries, each a plain mesh hung on a bone, written after its skin. */
function bakeHung(objects: Iterable<THREE.Object3D>, out: FarBuffers, vertex: number, index: number, maxVerts: number, maxIndices: number, burn: number): { verts: number; indices: number } {
  let verts = 0;
  let indices = 0;
  for (const object of objects) {
    object.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || !mesh.visible || finishPieces.has(mesh) || (mesh as unknown as THREE.SkinnedMesh).isSkinnedMesh) return;
      const wrote = bakeProp(mesh, out, vertex + verts, index + indices, maxVerts - verts, maxIndices - indices, burn);
      verts += wrote.verts;
      indices += wrote.indices;
    });
  }
  return { verts, indices };
}

/** How far past its last joint a body reaches, as a share of its height: a boot, a hand, a helmet. */
const REACH_PAST_JOINT = 0.2;

export class Character implements CharacterInstance {
  readonly archetype: string;
  readonly rig: RigDef;
  readonly root = new THREE.Group();
  readonly bones: THREE.Bone[];
  readonly mesh: THREE.SkinnedMesh;
  readonly anim: PooledAnimation;
  readonly severed = new Set<GoreRegion>();
  readonly strippedLimbs = new Map<number, number>();

  readonly allBones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  readonly props: AttachedProp[] = [];
  /** Follows the weapon's muzzle, when the archetype carries one. Read its world position to spawn shots. */
  muzzle: THREE.Object3D | null = null;
  /** Sits in the free list when false. */
  live = false;
  lod = 0;
  /** Frame number of the last animation update, so the library never advances an instance twice. */
  animFrame = -1;

  private readonly extras: number;
  private readonly data: Float32Array;
  private readonly hidden: Uint8Array;
  private readonly activeCaps = new Set<THREE.Bone>();
  /** Bones carrying a stand-in prop (distinct from `fold()`-only bones like the neck under a partial head stump). */
  private readonly standInBones = new Set<number>();
  private bloodTarget = 0;
  private bloodAt = 0;
  private restedSurface = false;
  private readonly book: SurfaceWoundBook;
  /** How far through its skin each region is (anatomy/wear.ts). Only a humanoid with flesh under its skin wears. */
  private readonly worn: WearBook;
  /** Where its skin is open on to what is under it (anatomy/open.ts). */
  private readonly opens: OpenBook;
  private readonly breaks: FracturePose;
  /** Null until a wound opens this body. */
  inside: THREE.SkinnedMesh | null = null;
  private backing: THREE.SkinnedMesh | null = null;
  private readonly cullSphere: PropertyDescriptor;
  private skeletonDirty = true;
  private boneTextureUploaded = false;
  private lastPoseSum = Number.NaN;
  private shadowActive = true;
  private shadowProps: THREE.Object3D[] | null = null;
  private bonesFrozen = false;
  /** Hits taken per bone that did not break it on their own, so sustained fire gets there too. */
  readonly stress: Float32Array;
  readonly torsoTrauma: TorsoTrauma = { energy: 0, at: 0, opened: false, hb: -1, worse: 0, wf: -1, we: 0 };
  /** Whether this body may draw the full inner body, or is past the cap on how many do (`rankInsides`). */
  private fullInside = true;
  private tissueStepAt = -Infinity;
  /** Temporary cavitation (gore/cavitation.ts): each pulse slot's start on the world clock and peak height (0: free). */
  private readonly cavAt = new Float64Array(CAV_PULSES);
  private readonly cavHeight = new Float32Array(CAV_PULSES);
  /** Last drawn age per contact. Separate slots can be interrupted on the same tick. */
  private readonly cavSample = new Float64Array(CAV_PULSES);
  /** Each pulse slot's slowness: 1 for a body's swell, `CavitationTuning.headSlow` for a head swelling to burst. */
  private readonly cavSlow = new Float32Array(CAV_PULSES).fill(1);
  private cavLive = 0;
  /**
   * The torn ring on a head swelling to burst (`tearHead`): the opening it grows, on the world clock from `ringAt`, while
   * `ringHead` (the head's hit radius) is over 0.
   */
  private readonly ringSpec = newOpenSpec();
  private ringAt = 0;
  private ringHead = 0;
  impactReveal?: ImpactReveal;
  private localHit?: ImpactReveal;
  private localAt = -Infinity;
  private localPending = false;

  /** Local shots use world time. Never restart a real-time tear after the replay has shown the hit. */
  private shotSurface(): ImpactReveal | undefined {
    const hit = this.localHit;
    if (this.impactReveal) {
      if (hit?.realtime) this.localAt = -Infinity;
      return this.impactReveal;
    }
    if (!hit || this.localAt === -Infinity) return;
    const age = (this.a.time.elapsed - this.localAt) / (hit.realtime ? 0.18 : 0.15);
    // At normal speed the exit starts at 21 ms and finishes settling at 89 ms.
    if (hit.realtime ? age >= 0.5 || this.lod !== 0 : age >= 0.65) {
      this.localAt = -Infinity;
      return;
    }
    if (this.localPending) {
      hit.prepare(this.skeleton, 0.115);
      this.localPending = false;
    }
    hit.age = age;
    return hit;
  }

  private headTear?: HeadTear;

  private startTear(offset: number, layer: TearLayer): void {
    if (this.lod >= FAR_LOD) return;
    this.headTear ??= new HeadTear(this.data);
    this.headTear.start(this.extras + offset * 4, layer, this.a.time.elapsed);
  }

  private clearTears(): void {
    this.localAt = -Infinity;
    this.impactReveal = undefined;
    this.skeleton.boneTexture!.image.data = this.data;
    if (!this.headTear?.active) return;
    this.headTear.clear();
  }

  constructor(readonly a: ArchetypeData) {
    this.archetype = a.id;
    this.rig = a.rig;
    this.allBones = makeBones(a);
    const skel = a.model.meta.skeleton;
    const rigCount = a.model.meta.rigBoneCount;
    this.bones = this.allBones.slice(0, rigCount);
    for (let i = 0; i < rigCount; i++) {
      const p = skel[i]!.parent;
      (p >= 0 ? this.allBones[p]! : this.root).add(this.allBones[i]!);
    }
    // Cap bones stay out of the scene graph until shown, so a healthy character pays nothing for them.
    for (let i = rigCount; i < skel.length; i++) {
      const b = this.allBones[i]!;
      b.scale.setScalar(COLLAPSED);
      b.updateMatrixWorld(true);
    }
    const { skeleton, extras } = makeSkeleton(this.allBones, a.bindInverses);
    this.skeleton = skeleton;
    this.extras = extras;
    this.data = skeleton.boneMatrices as Float32Array;
    this.installSkeletonUpdate();
    this.mesh = new THREE.SkinnedMesh(a.model.lods[0]!, a.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = true;
    this.root.add(this.mesh);
    this.root.updateMatrixWorld(true);
    this.mesh.bind(skeleton, new THREE.Matrix4());
    // Ragdolls carry the bones far from the root, so the culling sphere is read off them on demand: round every joint, and as much
    // more as a hand, a foot or the top of a head reaches past the last one. A man lying in the next room is hidden by its wall.
    const sphere = new THREE.Sphere();
    // A machine's or a creature's guns, legs and plates reach further than that: they keep the roomy ball round the hips.
    const past = a.rig.height * REACH_PAST_JOINT, most = a.rig.height * 1.15, man = a.def.rig === 'humanoid';
    const joints = man ? this.bones : this.bones.slice(0, 1);
    const mesh = this.mesh;
    this.cullSphere = {
      configurable: true,
      get: () => {
        let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
        for (let i = 0; i < joints.length; i++) {
          const e = joints[i]!.matrixWorld.elements, x = e[12]!, y = e[13]!, z = e[14]!;
          if (x < x0) x0 = x; if (x > x1) x1 = x;
          if (y < y0) y0 = y; if (y > y1) y1 = y;
          if (z < z0) z0 = z; if (z > z1) z1 = z;
        }
        sphere.radius = man ? Math.min(most, Math.hypot(x1 - x0, y1 - y0, z1 - z0) * 0.5 + past) : most;
        const w = mesh.matrixWorld.elements;
        const dx = (x0 + x1) * 0.5 - w[12]!, dy = (y0 + y1) * 0.5 - w[13]!, dz = (z0 + z1) * 0.5 - w[14]!;
        // Into mesh space. The root never scales, so the transpose is the inverse.
        sphere.center.set(dx * w[0]! + dy * w[1]! + dz * w[2]!, dx * w[4]! + dy * w[5]! + dz * w[6]!, dx * w[8]! + dy * w[9]! + dz * w[10]!);
        return sphere;
      },
    };
    Object.defineProperty(mesh, 'boundingSphere', this.cullSphere);
    this.hidden = new Uint8Array(this.allBones.length);
    this.stress = new Float32Array(rigCount);
    this.data[this.extras + EXTRA_INFO * 4 + 1] = Math.random() * 64;
    this.book = new SurfaceWoundBook(this.data, this.extras + EXTRA_WOUNDS * 4, count => {
      this.data[this.extras + EXTRA_INFO * 4] = count;
      this.skeletonDirty = true;
    }, a, this.hidden, this.bones);
    this.worn = new WearBook(this.data, this.extras + EXTRA_WEAR * 4, most => {
      this.data[this.extras + EXTRA_INFO * 4 + 3] = most;
      this.skeletonDirty = true;
    });
    this.opens = new OpenBook(this.data, this.extras + EXTRA_OPEN * 4, () => {
      this.skeletonDirty = true;
    });
    // Where the face begins, for the burnt face that keeps its mask (anatomy/open.ts, `BurntFace`).
    if (a.def.rig === 'humanoid') this.opens.neck = a.bindPositions[H.neck]!.y;
    this.anim = createAnimator(a.def, this);
    this.breaks = new FracturePose(a.rig, this.bones);
    // Wrapped here so a break holds through every animator, whatever it writes and however often it runs.
    const pose = this.anim.update.bind(this.anim);
    this.anim.update = (dt, lod, probing) => {
      pose(dt, lod, probing);
      if (probing) this.breaks.poseCurrent();
      else this.breaks.apply(dt);
    };
    // Whole-body hit flash is disabled (hitFlash() is a no-op), so no per-draw onBeforeRender hook is needed.
  }

  private skeletonUpdateFn: (() => void) | null = null;

  private installSkeletonUpdate(): void {
    if (!this.skeletonUpdateFn) {
      const skel = this.skeleton;
      const bones = this.allBones;
      this.skeletonUpdateFn = () => {
        // The swells' heights for this frame, written before the upload so the frame drawn shows them (three updates a
        // skeleton once a frame, before any pass draws it): no frame late, and still one upload a frame.
        if (this.cavLive > 0 || this.ringHead > 0) this.stepCavity();
        if (this.data[this.extras + EXTRA_PARAMS * 4]! < this.bloodTarget) this.stepBlood();
        this.stepTissue();
        const sum = poseSum(bones);
        const reveal = this.shotSurface();
        if (this.skeletonDirty || reveal || this.headTear?.active || !this.boneTextureUploaded || sum !== this.lastPoseSum) {
          this.skeletonDirty = false;
          this.boneTextureUploaded = true;
          this.lastPoseSum = sum;
          protoSkeletonUpdate.call(skel);
          const surface = this.headTear?.active ? this.headTear.frame(this.a.time.elapsed) : this.data;
          skel.boneTexture!.image.data = reveal?.frame(surface, this.data) ?? surface;
          // Upload the normal surface again even if the camera is cancelled on a frozen pose.
          if (reveal) this.skeletonDirty = true;
        }
        if (this.inside?.children.length) stepEdges(this.inside, this.a.time.elapsed);
      };
    }
    this.skeleton.update = this.skeletonUpdateFn;
  }

  private markChain(bone: number, value: number): void {
    this.hidden[bone] = value;
    for (const c of this.a.children[bone]!) this.markChain(c, value);
  }

  private showCap(index: number, parent: THREE.Bone): void {
    const cap = this.allBones[index]!;
    if (cap.parent === parent) return;
    cap.scale.setScalar(1);
    parent.add(cap);
    this.activeCaps.add(cap);
    this.skeletonDirty = true;
    this.setLod(this.lod, true);
  }

  hideLimb(boneIndex: number, showCap = true): void {
    if (this.hidden[boneIndex]) return;
    this.book.beforeSplit(this.a.time.elapsed);
    const def = this.rig.bones[boneIndex]!;
    this.bones[boneIndex]!.scale.setScalar(COLLAPSED);
    if (this.bonesFrozen) this.bones[boneIndex]!.updateMatrix();
    this.skeletonDirty = true;
    this.markChain(boneIndex, 1);
    this.book.chainChanged(this.a.time.elapsed, false);
    this.tissueStepAt = -Infinity;
    if (this.book.hasPatches) this.book.refit = true;
    for (let i = 0; i < this.bones.length; i++) {
      if (this.hidden[i]) this.severed.add(this.rig.bones[i]!.region);
    }
    const cap = this.a.model.capByBone.get(boneIndex);
    if (showCap && cap && def.parent >= 0) this.showCap(cap.parentCap, this.bones[def.parent]!);
    else if (this.book.hasPatches && this.inside) this.showInside(this.lod);
    for (const p of this.props) {
      // A prop already off the bone (a helmet shot off and flying) is not on the limb any more.
      if (this.hidden[p.bone] && p.object.parent === this.bones[p.bone]) p.object.visible = false;
    }
  }

  /** Restores a previously hidden/severed limb chain (used by Misprint's REPAIR winch). */
  restoreLimb(boneIndex: number): void {
    if (!this.hidden[boneIndex]) return;
    this.book.beforeSplit(this.a.time.elapsed);
    const restoreChain = (b: number): void => {
      this.hidden[b] = 0;
      const boneObj = this.bones[b];
      if (boneObj) {
        boneObj.scale.setScalar(1);
        if (this.bonesFrozen) boneObj.updateMatrix();
      }
      const capEntry = this.a.model.capByBone.get(b);
      if (capEntry) {
        const cap = this.allBones[capEntry.parentCap];
        if (cap && this.activeCaps.has(cap)) {
          cap.removeFromParent();
          cap.scale.setScalar(COLLAPSED);
          cap.updateMatrixWorld(true);
          this.activeCaps.delete(cap);
        }
      }
      // A torn stump mounted where this limb left (gore/stumps/limbs.ts) goes when the limb is back.
      for (let i = this.props.length - 1; i >= 0; i--) {
        const p = this.props[i]!;
        if (!p.untilReset || p.object.userData.limbStumpOf !== b) continue;
        p.object.removeFromParent();
        this.props.splice(i, 1);
      }
      for (const c of this.a.children[b]!) restoreChain(c);
    };
    restoreChain(boneIndex);
    this.book.chainChanged(this.a.time.elapsed, true);
    this.tissueStepAt = -Infinity;
    if (this.book.hasPatches) this.book.refit = true;
    this.severed.clear();
    for (let i = 0; i < this.bones.length; i++) {
      if (this.hidden[i]) this.severed.add(this.rig.bones[i]!.region);
    }
    for (const p of this.props) {
      if (!this.hidden[p.bone] && p.object.parent === this.bones[p.bone]) p.object.visible = true;
    }
    this.skeletonDirty = true;
    this.setLod(this.lod, true);
  }

  isHidden(boneIndex: number): boolean {
    return this.hidden[boneIndex] === 1;
  }

  addWound(boneIndex: number, worldPoint: THREE.Vector3, radius: number): void {
    const bone = this.bones[boneIndex];
    if (!bone) return;
    bone.getWorldPosition(paintDir).sub(worldPoint);
    if (paintDir.lengthSq() < 1e-6) paintDir.set(0, 0, -1);
    paint.bone = boneIndex;
    paint.point = worldPoint;
    paint.dir = paintDir.normalize();
    paint.radius = radius;
    this.wound(paint);
  }

  wound(hit: WoundHit): void {
    const bone = this.bones[hit.bone];
    if (!bone || this.hidden[hit.bone]) return;
    const time = this.a.time;
    const realtime = (time.slowmo ?? 1) >= 0.95;
    const shot = hit.family === Family.rapid || hit.family === Family.heavy || hit.family === Family.spread;
    if (this.lod === 0 && shot && (!realtime || (this.rig.bones[hit.bone]!.region !== 'head'
        && hit.kind <= WoundKind.crater && !hit.length && hasFlesh(this.a)))) {
      if (this.localAt !== time.elapsed || this.localHit?.realtime !== realtime) {
        this.localAt = time.elapsed;
        (this.localHit ??= new ImpactReveal()).capture(this.skeleton, realtime ? time.elapsed : undefined);
      }
      this.localPending = true;
    }
    const before = this.book.count;
    placeWound(this.a, this.book, bone, hit.bone, hit, this.lod === 0 && DevFlags.insideCap > 0);
    if (hit.trackDepth !== undefined) ImpactReveal.record(this.skeleton, spec, hit.trackDepth);
    // A precise hit appends a fresh slot even when the book has to recycle one.
    const fresh = this.book.count > before || (DevFlags.preciseHits && hit.surface?.part === -1);
    if (fresh && (spec.regions & WoundRegion.cranial) && spec.kind <= WoundKind.crater && !hit.length) {
      this.startTear(EXTRA_WOUNDS + (this.book.count - 1) * WOUND_TEXELS, spec.kind === WoundKind.exit ? 'exit' : 'entry');
    }
    // A second contact can arrive after this frame's first draw.
    if (this.book.lastTissueAt === this.a.time.elapsed) this.tissueStepAt = -Infinity;
    if (Gore4.aging) reopen(this.data, this.extras, spec, this.a.time.elapsed);
    this.skeletonDirty = true;
    this.showWounds();
  }

  loosePatch(): Island | undefined {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid') return;
    const patch = this.book.loosePatch();
    if (patch && this.opens.canLift(islandSpec(patch))) return patch;
  }

  liftPatch(patch: Island): boolean {
    if (!Gore6.islands || !hasFlesh(this.a) || this.hidden[patch.bone] || this.a.def.rig !== 'humanoid') return false;
    const opening = islandSpec(patch);
    if (!this.opens.canLift(opening)) return false;
    this.opens.add(opening);
    return this.opened(true);
  }

  get lastWoundPromoted(): boolean {
    return this.book.lastPromoted;
  }

  get roadContact() { return this.book.road; }

  get secondaryMotion(): boolean { return this.book.secondaryMotion; }

  pressTissue(bone: number, point: THREE.Vector3, inward: THREE.Vector3, drag: THREE.Vector3, load: number, seconds = 0): boolean {
    if (this.lod !== 0 || !this.inside?.visible || !this.root.visible || !this.root.parent ||
        !this.book.press(this.a.time.elapsed, bone, point, inward, drag, load, seconds)) return false;
    this.tissueStepAt = -Infinity;
    this.skeletonDirty = true;
    return true;
  }

  cavitate(boneIndex: number, point: THREE.Vector3, dir: THREE.Vector3, surface: SurfaceImpact | undefined, height: number, radius: number, reach: number, girth = radius, hold: CavityHold = 'none', slow = 1, merged = false, replace = false): boolean {
    const bone = this.bones[boneIndex];
    if (!bone || this.hidden[boneIndex] || height <= 0 || radius <= 0 || this.lod >= FAR_LOD) return false;
    // Pasted takes over the same contact. Its three fronts replace the ordinary wound's pulse.
    if (replace && this.cavLive) {
      const start = this.extras + EXTRA_CAV * 4;
      this.data.fill(0, start, start + CAV_PULSES * CAV_TEXELS * 4);
      this.cavHeight.fill(0);
      this.cavLive = 0;
    }
    // World to bind space as `placeWound` does: bind rotations are identity, so the bone's inverse and one add.
    bone.updateWorldMatrix(true, false);
    m.copy(bone.matrixWorld).invert();
    if (DevFlags.preciseHits && surface?.part === -1) v.copy(surface.point);
    else v.copy(point).applyMatrix4(m).add(this.a.bindPositions[boneIndex]!);
    n.copy(dir).transformDirection(m).multiplyScalar(reach);
    // A free slot, or the weakest now: a big blast's swell is not pushed out by a stray pellet after it. One still rising
    // counts at its peak, so two swells placed on one frame keep each other.
    let slot = 0, weakest = Infinity;
    const now = this.a.time.elapsed;
    for (let i = 0; i < CAV_PULSES; i++) {
      const h = this.cavHeight[i]!;
      if (h <= 0) { slot = i; break; }
      const t = (now - this.cavAt[i]!) / this.cavSlow[i]!;
      const loading = Gore5.contact && this.data[this.extras + (EXTRA_CAV + i * CAV_TEXELS) * 4 + 11]! < 0;
      const strength = t < (loading ? RELEASE_PEAK : CavitationTuning.rise) ? h : h * Math.abs(cavityEnvelope(t));
      if (strength < weakest) { weakest = strength; slot = i; }
    }
    if (this.cavHeight[slot]! <= 0) this.cavLive++;
    this.cavAt[slot] = this.a.time.elapsed;
    this.cavHeight[slot] = height;
    this.cavSample[slot] = -1;
    this.cavSlow[slot] = Math.max(1e-3, slow);
    const o = this.extras + (EXTRA_CAV + slot * CAV_TEXELS) * 4;
    const d = this.data;
    d[o] = v.x; d[o + 1] = v.y; d[o + 2] = v.z; d[o + 3] = 0;
    d[o + 4] = n.x; d[o + 5] = n.y; d[o + 6] = n.z; d[o + 7] = radius;
    d[o + 8] = Math.max(girth, radius);
    // A fade round the base of the neck, in bind space (a humanoid stands upright in it): on a body shot the head keeps
    // still above it (z > 0), on a head swell the body keeps still below it (z < 0).
    const humanoid = this.a.def.rig === 'humanoid' && hold !== 'none';
    const scale = this.rig.height / 1.85;
    const torso = humanoid && hold === 'torso';
    d[o + 9] = torso ? -1 : humanoid ? this.a.bindPositions[H.neck]!.y : 0;
    d[o + 10] = !humanoid || torso ? 0 : hold === 'head' ? CavitationTuning.headFade * 0.5 * scale : -CavitationTuning.neckFade * 0.5 * scale;
    // Third texel w < 0 is minus the contact radius. A merged cluster has a
    // measured centre but no single surface. Keep scripted and head pulses alone.
    const eligible = DevFlags.compression && boneIndex !== H.head && boneIndex !== H.neck && hold !== 'body';
    const precise = DevFlags.preciseHits && surface?.part === -1;
    if (eligible && Gore4.contact && (precise || merged)) d[o + 11] = -contactRadius(radius, scale, 0);
    else d[o + 11] = eligible && precise ? 1 : 0;
    // Only the wounded program draws a swell: a body with no wound yet goes on it while the pulse lives (`marked`).
    this.showWounds();
    return true;
  }

  /**
   * Opens the torn ring on a head swelling to burst (gore/index.ts `swellHead`; gore/cavitation.ts `headRingRadius`): a
   * patch of skin torn away round `worldPoint` (where the round went in, on the shooter's side) whose ragged, bloody rim
   * grows from the hit to the burst, drawn by the skin's own opening (anatomy/open.ts) with the meat showing through it.
   * `headRadius` is the head's hit radius. False if this body cannot open (a machine, `?underskin=0`). Each screen does
   * its own from the same hit: nothing is sent.
   */
  tearHead(boneIndex: number, worldPoint: THREE.Vector3, headRadius: number): boolean {
    if (headRadius <= 0 || this.lod >= FAR_LOD) return false;
    if (!this.openPatch(boneIndex, worldPoint, headRingRadius(0, headRadius), CavitationTuning.ringDepth)) return false;
    // `openSpec` holds what was just placed (bind space): grown in place each frame, it joins the same patch.
    Object.assign(this.ringSpec, openSpec);
    this.ringAt = this.a.time.elapsed;
    this.ringHead = headRadius;
    return true;
  }

  /** The torn ring's radius now: its patch grows to it, and once at full size it stops being stepped. */
  private stepRing(now: number): void {
    const t = now - this.ringAt;
    const r = headRingRadius(t, this.ringHead);
    if (r > this.ringSpec.radius + 1e-4) {
      this.ringSpec.radius = r;
      this.opens.add(this.ringSpec);
    }
    if (t >= CavitationTuning.headBeat) this.ringHead = 0;
  }

  /**
   * Each live swell's height now, on the world clock, from the skeleton's once-a-frame update (so only while the body is
   * drawn). A slot past its life is freed.
   */
  private stepCavity(): void {
    const now = this.a.time.elapsed;
    const d = this.data;
    if (this.ringHead > 0) this.stepRing(now);
    for (let i = 0; i < CAV_PULSES; i++) {
      const h = this.cavHeight[i]!;
      if (h <= 0) continue;
      const t = (now - this.cavAt[i]!) / this.cavSlow[i]!;
      const o = this.extras + (EXTRA_CAV + i * CAV_TEXELS) * 4 + 3;
      if (t >= CavitationTuning.life) {
        this.cavHeight[i] = 0;
        this.cavLive--;
        d[o] = 0;
        d[o + 8] = 0;
      } else {
        const contact = d[o + 8]!;
        if (contact < 0) {
          const previous = this.cavSample[i]!;
          // A paused clock or a second render pass sees the exact same sample.
          if (Gore5.contact && previous === t) continue;
          const sample = Gore5.contact ? contactSampleTime(t, previous) : t;
          this.cavSample[i] = t;
          const r = contactRadius(d[o + 4]!, this.rig.height / 1.85, sample);
          d[o] = contactHeight(sample, h, r);
          // The ordinary negative wobble is a broad contraction, never a second indentation.
          d[o + 8] = t >= CONTACT_END ? 0 : -r;
        } else if (contact > 0 && t < CavitationTuning.rise) {
          // Legacy 12 ms compression and 40 ms peak.
          const u = Math.max(0, t / CavitationTuning.rise);
          const press = Math.min(0.018, h * 0.65);
          d[o] = u < 0.3 ? -press * (1 - (u / 0.3) ** 2) : h * (1 - ((1 - u) / 0.7) ** 2);
        } else d[o] = h * cavityEnvelope(t);
      }
    }
    // Goes up with this frame's bones: one upload a frame, never two.
    this.skeletonDirty = true;
  }

  /**
   * A region of this body stands at `spent` of its health pool, 0 to 1, after a hit of `kind`: its skin is torn that far
   * through, to muscle and then to bone (anatomy/wear.ts; drawn by the skin shader). Only what is seen: nothing reads it back.
   */
  setWear(region: GoreRegion, spent: number, kind: WearKindId): void {
    if (this.a.def.rig !== 'humanoid' || !hasFlesh(this.a)) return;
    this.worn.set(region, spent, kind);
    this.skeletonDirty = true;
    this.showWounds();
  }

  /** The same for a region with no pool of its own (the trunk): `share` more of it is worn. */
  addWear(region: GoreRegion, share: number, kind: WearKindId, most = 1): void {
    if (this.a.def.rig !== 'humanoid' || !hasFlesh(this.a)) return;
    this.worn.set(region, Math.min(this.worn.amount(region) + share, Math.max(most, this.worn.amount(region))), kind);
    this.skeletonDirty = true;
    this.showWounds();
  }

  /** How worn a region is drawn, 0 to 1. */
  wearOf(region: GoreRegion): number {
    return this.worn.amount(region);
  }

  /**
   * Strips a limb to the bone (gore overhaul 2, stage 1): a band right round the limb segment `boneIndex` (an upper
   * arm, a forearm, a thigh or a shin), centred as near the world point as the segment allows and `half` metres either
   * side of it. The skin and the muscle go, the bones stay, the ends are ragged and the skin there is drawn in to the
   * flesh. A second band on the same segment that touches the first becomes one with it. On any other bone it is a
   * patch of that size instead. `depth` is an `OpenDepth` (default: to the bone); `char` 0 raw to 1 charred. Returns
   * false if this body cannot be opened (a machine, or `?underskin=0`). Each screen opens its own bodies: nothing is sent.
   */
  stripLimb(boneIndex: number, worldPoint: THREE.Vector3, half: number, depth: number = OpenDepth.toBone, char = 0): boolean {
    if (this.hidden[boneIndex]) return false;
    const band = SEGMENT_END[boneIndex] !== undefined;
    return this.opened(placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, band ? OpenShape.band : OpenShape.patch, worldPoint, null, half, depth, char, 0.85));
  }

  /**
   * Bores a hole right through the body: a tunnel `radius` metres wide along `worldDir` from the world point where the
   * round went in, a little wider where it comes out. Skin, muscle, organs and bone go along it, and the far side is
   * cut, so there is daylight through it. `depth` under `OpenDepth.through` leaves the bone (or, lower, the muscle) in it;
   * over 1 (to 2) makes the wall steeper, so the hole is open nearly to its edge. `ragged` 0 a clean edge to 1 torn (a
   * round's is 0.6): a scripted tunnel (gore/breaks.ts) asks for a clean, steep one.
   */
  boreThrough(boneIndex: number, worldPoint: THREE.Vector3, worldDir: THREE.Vector3, radius: number, char = 0, depth: number = OpenDepth.through, ragged = 0.6, tag = 0, travel?: number): boolean {
    if (this.hidden[boneIndex]) return false;
    // `ragged`: 0.6 a round's torn edge; a blade's (gore/stabHole.ts) is cleaner. `tag`: whose it is, to close it by.
    return this.opened(placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, OpenShape.bore, worldPoint, worldDir, radius, depth, char, ragged, this.localHit, tag, travel));
  }

  /** Closes the openings tagged `tag` (a stab hole's two bores, gore/stabHole.ts): the skin is whole there again. */
  closeOpenings(tag: number): boolean {
    return this.opened(this.opens.removeTag(tag) > 0);
  }

  /** Clears muscle strands across open bores past bone depth on this body only (anatomy/open.ts, interior.ts). */
  cleanBores(on: boolean): void {
    this.opens.clean = on;
  }

  /**
   * Opens a patch of skin: a ball of the body `radius` metres round a world point on the skin, to `depth` (an
   * `OpenDepth`: to the muscle, to the bone, or through). A call whose point lies inside a patch already there grows that
   * one (the wider radius, the deeper depth, the higher char), so a burn point is one patch called again as it spreads.
   */
  openPatch(boneIndex: number, worldPoint: THREE.Vector3, radius: number, depth: number = OpenDepth.toMuscle, char = 0): boolean {
    if (this.hidden[boneIndex]) return false;
    const before = this.opens.count;
    const did = placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, OpenShape.patch, worldPoint, null, radius, depth, char, 0.8, this.localHit);
    if (this.opens.count > before && boneIndex === H.head && !char && depth <= OpenDepth.toBone) {
      this.startTear(EXTRA_OPEN + OPEN_HEAD_TEXELS + before * OPEN_TEXELS, 'patch');
    }
    return this.opened(did);
  }

  /**
   * Fire's driver of the same layer: how far the fire has burnt the skin open, 0 to 1, in holes that spread from where
   * the fire caught (`setBurnOrigin`; with none, everywhere at once). The skin and the clothes go, plate stays, and the
   * inner body shows charred and shrunken: at 0.3 holes where it caught, at 0.6 most of the skin there and half of it
   * at the far end of the body, at 1 all of it. Charred flesh never leaves a clean skeleton (anatomy/interior.ts). It
   * is apart from `setBurn` (the char on the skin) and `setBurnThrough` (the paint and the shrink): drive it after them.
   */
  setBurnOpen(amount: number): void {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid' || !DevFlags.underSkin) return;
    if (Math.abs(this.opens.fire - amount) <= SURFACE_EPS) return;
    this.opens.fire = amount;
    this.skeletonDirty = true;
    this.showWounds();
  }

  /** The two unused components of the fire header stay with this body through a cut or bake. */
  setBlastSide(x: number, z: number, heat: number, glow: number): void {
    const h = this.extras + EXTRA_BURN * 4;
    this.data[h + 2] = x;
    this.data[h + 3] = z;
    // Leave props on the cool half alone. setBurn would also char every attachment.
    this.data[this.extras + EXTRA_PARAMS * 4 + 2] = heat;
    this.setBurnOpen(heat * 0.92);
    this.setEmber(heat * glow);
  }

  get burnOpen(): number {
    return this.opens.fire;
  }

  /**
   * Which of the two burnt faces this body shows when fire opens its skin (anatomy/open.ts, `BurntFace`): the charred
   * skull with its teeth bared, or the mask melted into the face. Pick it from the enemy's id with `burntFaceFor(uid)`,
   * so every co-op screen shows the same face with nothing sent. A reused body goes back to the skull. Stage 3a: call
   * this when the body catches fire, take the helmet (and goggles, respirator) off it as the fire opens the head, and the
   * face shows through `setBurnOpen` with nothing more.
   */
  setBurntFace(face: BurntFaceId): void {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid' || !DevFlags.underSkin || this.opens.face === face) return;
    this.opens.face = face;
    this.skeletonDirty = true;
    this.showWounds();
  }

  get burntFace(): BurntFaceId {
    return this.opens.face;
  }

  /** How many openings its skin carries (not counting fire's). */
  get openings(): number {
    return this.opens.count;
  }

  private opened(did: boolean): boolean {
    if (did) {
      this.book.exposeTracks();
      this.skeletonDirty = true;
      this.showWounds();
    }
    return did;
  }

  /** Whether anything on this body needs the wounded program: a wound, worn skin, skin burnt through, an opening, or a swell. */
  private get marked(): boolean {
    return this.book.count > 0 || this.worn.most > 0 || this.burnThrough > 0 || this.opens.any || this.cavLive > 0;
  }

  /** Whether there is a hole in its skin to draw the inside through: a wound that cut, or an opening. */
  private get holed(): boolean {
    return this.book.open > 0 || this.opens.any;
  }

  private veil: THREE.Material | null = null;

  /**
   * A cloak (enemies/commander/cloakLook.ts): while it is up his skin is drawn with this and nothing he wears or carries is drawn at all.
   * Every change of level or wound asks `skinMaterialFor`, so it stays up through them. Null takes it off.
   */
  get cloak(): THREE.Material | null {
    return this.veil;
  }
  set cloak(material: THREE.Material | null) {
    if (material === this.veil) return;
    this.veil = material;
    this.mesh.material = this.skinMaterialFor(this.lod);
  }

  private skinMaterialFor(lodIndex: number): THREE.Material {
    if (this.veil) return this.veil;
    if (lodIndex >= FAR_LOD) {
      return DevFlags.preciseHits && this.book.count > 0 ? this.a.farWoundMaterial ?? this.a.farMaterial : this.a.farMaterial;
    }
    if (!this.marked) return this.a.material;
    return this.holed ? this.a.woundDiscardMaterial : this.a.woundMaterial;
  }

  /** Puts the body on the wounded program, with its inside if it has been opened. */
  private showWounds(): void {
    if (!this.marked) return;
    this.mesh.material = this.skinMaterialFor(this.lod);
    if (!this.holed || !hasFlesh(this.a)) return;
    const geometry = insideGeometry(this.a, this.lod, this.opens, this.book, this.fullInside);
    if (!this.inside) {
      this.inside = makeInside(this.a, this.skeleton, geometry);
      this.backing = makeBacking(this.a, this.mesh.geometry, this.skeleton);
      this.backing.castShadow = this.mesh.castShadow;
      Object.defineProperty(this.inside, 'boundingSphere', this.cullSphere);
      Object.defineProperty(this.backing, 'boundingSphere', this.cullSphere);
      this.root.add(this.inside, this.backing);
      insideBodies.push(this);
    }
    this.showInside(this.lod, geometry);
  }

  /** A live patch can be smaller than the opening needed for the full interior. */
  get tissueAge(): number | undefined {
    const at = this.book.lastTissueAt;
    if (at === -Infinity) return;
    return this.lod === 0 && this.inside?.visible && this.root.visible && this.root.parent ? this.a.time.elapsed - at : Infinity;
  }

  /** Called on upload, including at rest. Ranking can retire a patch without stepping it or touching permanent damage. */
  stepTissue(admitted = true): boolean {
    const now = this.a.time.elapsed;
    if (this.book.lastTissueAt === -Infinity || (admitted && this.tissueStepAt === now)) return false;
    this.tissueStepAt = now;
    if (!this.book.stepTissue(now, admitted && Gore4.tissue && this.lod === 0 && DevFlags.insideCap > 0)) return false;
    this.skeletonDirty = true;
    return true;
  }

  /** On the scene, opened, drawing its inner body up close, with something to see the full one through (`rankInsides`). */
  wantsFullInside(): boolean {
    const inside = this.inside;
    return inside !== null && inside.visible && this.root.parent !== null && this.lod < 1 && this.holed
      && (needsFullInside(this.opens, this.book) || !this.a.interiorFar);
  }

  /** `rankInsides`' answer: the full inner body, or past the cap the lighter one. */
  allowFullInside(full: boolean): void {
    if (full === this.fullInside) return;
    this.fullInside = full;
    if (this.inside) {
      this.inside.geometry = this.shaped(insideGeometry(this.a, this.lod, this.opens, this.book, full));
      if (this.lod === 0 && needsSectionFit(this.inside)) {
        fitTears(this.inside, this.mesh.geometry, this.book, this.data, this.extras + EXTRA_WOUNDS * 4, true, this.hidden);
      }
      fleshDue(this);
    }
  }

  /** Past `insideLod` a hole is a few pixels of dark, which the backing alone gives it. */
  private showInside(lod: number, geometry?: THREE.BufferGeometry): void {
    const open = lod < FAR_LOD;
    const casts = this.mesh.castShadow || this.backing!.castShadow;
    this.inside!.visible = open && (lod < 1 || lod < insideLod(this.a));
    if (this.inside!.visible) {
      this.inside!.geometry = this.shaped(geometry ?? insideGeometry(this.a, lod, this.opens, this.book, this.fullInside));
    }
    this.backing!.visible = open;
    this.backing!.geometry = this.mesh.geometry;
    this.mesh.castShadow = casts && !open;
    this.backing!.castShadow = casts && open;
    if (this.opens.any && !this.book.collectingTracks) this.book.exposeTracks();
    fitTears(this.inside!, this.mesh.geometry, this.book, this.data, this.extras + EXTRA_WOUNDS * 4, lod === 0, this.hidden);
    if (this.a.def.rig === 'humanoid') fleshDue(this);
    if (!this.holed && this.flesh.mesh) this.flesh.mesh.visible = false;
  }

  fitSolidNow(): boolean {
    return !this.inside || fitFlesh(this.flesh, this.inside, this.a.model.lods[0]!, this.inside.geometry, this.a.fleshMaterial, this.data, this.extras, this.lod, this.hidden);
  }

  /** Between which heights of him, standing, a broken rib can hang. */
  private get ribBand(): readonly [number, number] {
    const b = this.a.bindPositions, s = this.a.def.proportions.scale;
    return [b[H.chest]!.y - 0.07 * s, b[H.neck]!.y - 0.06 * s];
  }

  /** What hangs off a torn edge is made of the same flesh as the edge (gore/flaps.ts), and cut from the same skin. */
  get fleshSource() { return this.a.flapMaterial ? { skin: this.a.model.lods[0]!, hidden: this.hidden, material: this.a.flapMaterial, ribs: this.ribBand } : undefined; }

  /** The solid edges of what is open on him now (anatomy/flesh). */
  readonly flesh = newFleshFit();

  /**
   * Snaps a limb at `bone`, the joint at its top. Holds in animation, and a ragdoll made from this body gets that joint
   * with its limits open. Returns false if it was already broken.
   */
  fracture(bone: number, style: FractureStyle, skew = 0): boolean {
    if (this.hidden[bone] || this.isFractured(bone)) return false;
    this.data[this.extras + EXTRA_INFO * 4 + 2] += 2 ** bone;
    this.skeletonDirty = true;
    this.breaks.add(bone, style, skew);
    return true;
  }

  /** A medic's splint (outpost/medic.ts): the limb answers again, and its skin loses the kink. */
  mendFracture(bone: number): void {
    if (!this.isFractured(bone)) return;
    this.data[this.extras + EXTRA_INFO * 4 + 2] -= 2 ** bone;
    this.skeletonDirty = true;
    this.breaks.mend(bone);
  }

  isFractured(bone: number): boolean {
    return (this.data[this.extras + EXTRA_INFO * 4 + 2]! / 2 ** bone) % 2 >= 1;
  }

  /** The material to give a world-space copy of this body. The wounded one only works on a skeleton. */
  get skinMaterial(): THREE.Material {
    return this.a.material;
  }

  setBloodiness(amount: number): void {
    const next = hasFlesh(this.a) ? Math.fround(Math.min(1, Math.max(0, amount))) : 0;
    if (Math.abs(this.bloodTarget - next) <= SURFACE_EPS) return;
    // Hits add to the full amount immediately. Only the surface takes time to absorb it.
    this.stepBlood();
    this.bloodTarget = next;
    const idx = this.extras + EXTRA_PARAMS * 4;
    if (this.data[idx]! <= next) return;
    this.data[idx] = next;
    this.skeletonDirty = true;
  }

  private stepBlood(): void {
    const now = this.a.time.elapsed;
    const idx = this.extras + EXTRA_PARAMS * 4;
    const wet = this.data[idx]!;
    const next = Math.min(this.bloodTarget, wet + Math.max(0, now - this.bloodAt) / BODY_SOAK_SECONDS);
    this.bloodAt = now;
    if (next === wet) return;
    this.data[idx] = next;
    this.skeletonDirty = true;
  }

  restSurface(): void {
    if (!Gore6.aging) return;
    this.restedSurface = true;
    if (!DevFlags.bloodMap || !this.a.bloodPool) return;
    this.a.bloodPool.remember(this);
    this.a.bloodPool.showPaint(this, this.a.time.elapsed, this.lod === 0);
  }

  settleEdges(): boolean { return settleEdges(this.inside, this.a.time.elapsed); }

  cutEdges(chain: Uint8Array) { return this.restedSurface ? captureEdges(this.inside, chain) : undefined; }

  dryAt({ point: p, normal: n, mask }: SurfaceImpact): number {
    return drynessAt(this.data, this.extras, this.a.time.elapsed, mask, p.x, p.y, p.z, -n.x, -n.y, -n.z);
  }

  /** Total blood deposited, including what is still soaking in. */
  get bloodiness(): number {
    return this.bloodTarget;
  }

  /** Sets the pooled dynamic UV blood layer (`layer` is 1-based; 0 = clean/skip). Machines stay clean. */
  setBloodMapLayer(layer: number, active = 0, soak = 0): void {
    const o = this.extras + EXTRA_BLOOD_MAP * 4;
    if (!hasFlesh(this.a) || layer <= 0) {
      if (this.data[o] === 0 && this.data[o + 1] === 0 && this.data[o + 2] === 0) return;
      // When the pool reclaims a nearby body's map, ease in the previously hidden fallback patches.
      if (this.data[o] > 0 && DevFlags.bloodFlow && this.lod < FAR_LOD) {
        this.data[this.extras + EXTRA_PARAMS * 4] = 0;
        this.bloodAt = this.a.time.elapsed;
      }
      this.data[o] = 0;
      this.data[o + 1] = 0;
      this.data[o + 2] = 0;
      this.skeletonDirty = true;
      return;
    }
    if (
      this.data[o] === layer &&
      Math.abs(this.data[o + 1]! - active) <= SURFACE_EPS &&
      Math.abs(this.data[o + 2]! - soak) <= SURFACE_EPS
    ) return;
    this.data[o] = layer;
    this.data[o + 1] = active;
    this.data[o + 2] = soak;
    this.skeletonDirty = true;
  }

  /** 1-based dynamic blood map layer index, or 0 if clean. */
  get bloodMapLayer(): number {
    return this.data[this.extras + EXTRA_BLOOD_MAP * 4]! | 0;
  }

  hitFlash(_intensity: number): void {
    // Whole-body red impact flash disabled: it hid the blood mist puff and looked cartoony.
  }

  /** 0..1 char from fire. Embers crawl across as it rises. Past `KIT_CHARS_AT` what it carries is burnt too. */
  setBurn(amount: number): void {
    const idx = this.extras + EXTRA_PARAMS * 4 + 2;
    if (Math.abs(this.data[idx]! - amount) > SURFACE_EPS) {
      this.data[idx] = amount;
      this.skeletonDirty = true;
    }
    const kit = amount >= KIT_CHARS_AT;
    if (kit === this.kitCharred) return;
    this.kitCharred = kit;
    // A prop that has left its bone (a helmet shot off) is not his any more.
    for (const p of this.props) if (p.object.parent === this.bones[p.bone]) charKit(p.object, kit);
  }

  private kitCharred = false;

  /**
   * Where the fire caught: a world point on `bone`. From then on the char walks out across the body from there instead of
   * coming up everywhere at once, and the skin burns through there first. The first point a fire is given is kept.
   */
  setBurnOrigin(boneIndex: number, worldPoint: THREE.Vector3): void {
    const o = this.extras + EXTRA_FIRE * 4;
    const bone = this.bones[boneIndex];
    if (!bone) return;
    // World to bone local, then bone local to bind space, as a wound is placed.
    bone.updateWorldMatrix(true, false);
    v.copy(worldPoint).applyMatrix4(m.copy(bone.matrixWorld).invert()).add(this.a.bindPositions[boneIndex]!);
    // Caught already: somewhere new the fire touched is another place it eats in from (stage 3a), if it is far enough
    // from the others to be a place of its own.
    if (this.data[o + 3]! > 0) {
      this.addBurnPoint(v.x, v.y, v.z);
      return;
    }
    this.data[o] = v.x;
    this.data[o + 1] = v.y;
    this.data[o + 2] = v.z;
    this.data[o + 3] = 1;
    this.skeletonDirty = true;
  }

  /**
   * Another place the fire eats into the skin from (gore overhaul 2, stage 3a; anatomy/glsl.ts `EXTRA_BURN`), bind space.
   * It opens from now on, on a clock of its own that catches up with the rest by the time the body is wholly burnt open.
   * Ignored nearer than `BURN_POINT_GAP` to where it caught or to another point, and past `BURN_PLAIN` of them. True if it
   * was kept.
   */
  private addBurnPoint(x: number, y: number, z: number): boolean {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid' || !DevFlags.underSkin) return false;
    const d = this.data;
    const o = this.extras + EXTRA_FIRE * 4;
    if (Math.hypot(x - d[o]!, y - d[o + 1]!, z - d[o + 2]!) < BURN_POINT_GAP) return false;
    const bh = this.extras + EXTRA_BURN * 4;
    for (let i = 0; i < BURN_PLAIN; i++) {
      const q = bh + (1 + i) * 4;
      if (d[q + 3]! > 0.5) {
        if (Math.hypot(x - d[q]!, y - d[q + 1]!, z - d[q + 2]!) < BURN_POINT_GAP) return false;
        continue;
      }
      d[q] = x; d[q + 1] = y; d[q + 2] = z;
      d[q + 3] = BurnPointCode.plain + Math.min(0.95, this.opens.fire);
      d[bh] = Math.max(d[bh]!, i + 1);
      this.skeletonDirty = true;
      return true;
    }
    return false;
  }

  /** Places fire eats in from besides where it caught, 0 to `BURN_PLAIN`. */
  get burnPoints(): number {
    const bh = this.extras + EXTRA_BURN * 4;
    let n = 0;
    for (let i = 0; i < BURN_PLAIN; i++) if (this.data[bh + (1 + i) * 4 + 3]! > 0.5) n++;
    return n;
  }

  /**
   * A white phosphorus speck's hole (stage 3a, for 3c's specks; `slot` 0 to `BURN_SPECKS - 1`): the skin round the point
   * `local` on `boneIndex` (in that bone's own space, metres, as gore/phosphorus.ts keeps a speck) is burnt open to the
   * bone out to `radius` metres, ragged, whatever the rest of the body is doing. Call it again with a larger radius as
   * it eats in; 0 takes it away. Flesh humanoids only.
   */
  setBurnSpeck(slot: number, boneIndex: number, local: THREE.Vector3, radius: number): void {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid' || !DevFlags.underSkin) return;
    if (slot < 0 || slot >= BURN_SPECKS || !this.bones[boneIndex]) return;
    const d = this.data;
    const bh = this.extras + EXTRA_BURN * 4;
    const q = bh + (1 + BURN_PLAIN + slot) * 4;
    const code = radius > 0.001 ? BurnPointCode.speck + radius : 0;
    if (Math.abs(d[q + 3]! - code) <= 1e-4) return;
    v.copy(local).add(this.a.bindPositions[boneIndex]!);
    d[q] = v.x; d[q + 1] = v.y; d[q + 2] = v.z; d[q + 3] = code;
    let used = 0, widest = 0;
    for (let i = 0; i < BURN_POINTS; i++) {
      const w = d[bh + (1 + i) * 4 + 3]!;
      if (w > 0.5) used = i + 1;
      if (w >= BurnPointCode.speck) widest = Math.max(widest, w - BurnPointCode.speck);
    }
    d[bh] = used;
    d[bh + 1] = widest;
    this.skeletonDirty = true;
    if (widest > 0) this.showWounds();
  }

  /**
   * How far fire has burnt the skin open, 0..1, at the bind-space point `up` metres above `boneIndex`'s joint (the skin
   * shader's `op2FireOpen`, without its noise): the burnt face's headgear melts by it (gore/burnBody.ts).
   */
  fireOpenOver(boneIndex: number, up = 0): number {
    const at = this.a.bindPositions[boneIndex];
    if (!at || !hasFlesh(this.a) || !DevFlags.underSkin) return 0;
    // As the skull face would have it: the mask face's helmet melts off all the same, and its mask stays on under it.
    return fireOpenAt(this.data, this.extras, at.x, at.y + up, at.z + 0.06, 0.5, false);
  }

  /**
   * What `meltHeadgear` and `shedHeadgear` took from each prop: where it sat on its bone and its own shape (gore swaps in a
   * melting copy, gore/headgearMelt.ts), to put it back at reset.
   */
  private readonly headgearBase = new Map<THREE.Object3D, { bone: number; pos: THREE.Vector3; quat: THREE.Quaternion; scale: THREE.Vector3; geometry: THREE.BufferGeometry | null }>();

  private keepHeadgearBase(p: AttachedProp): void {
    if (this.headgearBase.has(p.object)) return;
    const mesh = p.object as THREE.Mesh;
    const geometry = mesh.isMesh && !mesh.geometry.userData.meltPiece ? mesh.geometry : null;
    this.headgearBase.set(p.object, { bone: p.bone, pos: p.object.position.clone(), quat: p.object.quaternion.clone(), scale: p.object.scale.clone(), geometry });
  }

  /** The headgear still on his head, into `out` (cleared): every prop worn on the head bone, as `meltHeadgear` moves them. */
  headgearOn(out: THREE.Object3D[]): number {
    out.length = 0;
    const head = H.head;
    for (const p of this.props) {
      if (p.bone !== head || p.untilReset || p.object.parent !== this.bones[head] || !p.object.visible) continue;
      this.keepHeadgearBase(p);
      out.push(p.object);
    }
    return out.length;
  }

  /**
   * The headgear on the head (a helmet, its goggles and respirator: one prop on the head bone) going soft in the fire,
   * `k` 0..1 (stage 3a, gore/burnBody.ts): it sinks, slumps forward over the face and spreads as it sags. Props already
   * off the head (shot off, shed) are left alone. Put back at reset.
   */
  meltHeadgear(k: number): void {
    const head = H.head;
    const t = Math.min(1, Math.max(0, k));
    for (const p of this.props) {
      if (p.bone !== head || p.untilReset || p.object.parent !== this.bones[head]) continue;
      this.keepHeadgearBase(p);
      const base = this.headgearBase.get(p.object)!;
      const s = base.scale.x;
      p.object.position.set(base.pos.x, base.pos.y - 0.022 * s * t, base.pos.z + 0.008 * s * t);
      p.object.quaternion.copy(base.quat).multiply(q.setFromAxisAngle(X_AXIS, 0.14 * t));
      p.object.scale.set(base.scale.x * (1 + 0.05 * t), base.scale.y * (1 - 0.12 * t), base.scale.z * (1 + 0.04 * t));
      // Blackened from the moment the fire reaches it, whatever the rest of his kit has come to.
      if (t > 0) charKit(p.object, true);
    }
  }

  /**
   * The melted headgear sloughs off the head: each prop still on the head bone goes into `out` (cleared) and is hidden, for
   * gore to drop a charred copy of it where it hung (gore/headgearMelt.ts). It stays one of his props, on its bone and
   * hidden, and is shown again at reset. The count.
   */
  shedHeadgear(out: THREE.Object3D[]): number {
    this.headgearOn(out);
    // Temporary helmet attachments (including elite visors and restored
    // corpse gear) share the head bone with scripted replacement heads.
    if (!this.standInBones.has(H.head)) for (const p of this.props) {
      if (p.bone === H.head && p.untilReset && p.object.parent === this.bones[H.head] && p.object.visible) out.push(p.object);
    }
    for (const o of out) o.visible = false;
    return out.length;
  }

  /** What he carries on his back as one big piece (an ammunition drum, a rocket pack, tanks), into `out` and hidden until reset. */
  shedPack(out: THREE.Object3D[]): number {
    out.length = 0;
    for (const p of this.props) {
      if (p.bone !== H.chest || p.untilReset || p.object.parent !== this.bones[H.chest] || !p.object.visible || !PACKS.has(p.object.name)) continue;
      this.keepHeadgearBase(p);
      out.push(p.object);
      p.object.visible = false;
    }
    return out.length;
  }

  /** Puts headgear that melted or fell back on the head as it was (reset). */
  private restoreHeadgear(): void {
    for (const [object, base] of this.headgearBase) {
      if (object.parent !== this.bones[base.bone]) this.bones[base.bone]!.add(object);
      object.position.copy(base.pos);
      object.quaternion.copy(base.quat);
      object.scale.copy(base.scale);
      object.visible = true;
      if (base.geometry) (object as THREE.Mesh).geometry = base.geometry;
    }
    this.headgearBase.clear();
  }

  /**
   * How far the fire has burnt through the skin, 0 to 1: charred muscle and then bone show where it has burnt longest,
   * nearest where it caught (the skin shader's FIRE_DRIVER, drawn by the one skin-gone path it shares with wear). Flesh
   * only: a machine's skin does not burn through.
   */
  setBurnThrough(amount: number): void {
    if (!hasFlesh(this.a)) return;
    const idx = this.extras + EXTRA_FIRE * 4 + 5;
    if (Math.abs(this.data[idx]! - amount) <= SURFACE_EPS) return;
    this.data[idx] = amount;
    this.skeletonDirty = true;
    if (amount > 0) this.showWounds();
  }

  get burnThrough(): number {
    return this.data[this.extras + EXTRA_FIRE * 4 + 5]!;
  }

  /** The char on it now, as `setBurn` left it. */
  get burn(): number {
    return this.data[this.extras + EXTRA_PARAMS * 4 + 2]!;
  }

  /** How hot its char still is: 1 alight, fading to 0 cold. It is the glow in the cracks (gore/fire.ts keeps it). */
  setEmber(heat: number): void {
    const idx = this.extras + EXTRA_FIRE * 4 + 4;
    if (Math.abs(this.data[idx]! - heat) <= SURFACE_EPS) return;
    this.data[idx] = heat;
    this.skeletonDirty = true;
  }

  /**
   * How dry the blood and the bared flesh on it are drawn, 0 wet to 1 dry (the skin shader, "drying"): gore dries the dead
   * where they lie, in a few steps, as the blood on the floor round them dries. Kept in the spare channel of fire's second
   * texel, so it goes with a baked body's snapshot and a limb cut from the body.
   */
  setDry(amount: number): void {
    const idx = this.extras + EXTRA_FIRE * 4 + 7;
    if (Math.abs(this.data[idx]! - amount) <= SURFACE_EPS) return;
    this.data[idx] = amount;
    this.skeletonDirty = true;
  }

  /**
   * An organ has been thrown out of this body (a blow-out): it is no longer drawn inside it. `left` chooses the lung.
   * Kept in the body's texels, so it goes with a baked body's snapshot and with a top half cut from it, and ends at reset.
   */
  takeOrgan(organ: 'lung' | 'heart' | 'liver' | 'stomach', left = false): void {
    this.removeAnatomy(organ === 'lung' ? (left ? Organ.lungL : Organ.lungR) : Organ[organ]);
  }

  private get fittedSurface(): THREE.BufferGeometry | undefined {
    const patch = this.inside?.children.find(c => c.name === 'torn-surface') as THREE.SkinnedMesh | undefined;
    return patch?.geometry;
  }

  batchOrganTracks(collecting: boolean): void {
    if (collecting) {
      this.book.collectingTracks = true;
      return;
    }
    if (!this.book.collectingTracks) return;
    if (this.book.tracks && (this.book.displayTracks || this.opens.any || this.book.hasPatches)) {
      this.book.exposeTracks();
      this.skeletonDirty = true;
      if (this.inside) this.showInside(this.lod);
    } else this.book.collectingTracks = false;
  }

  get organInjuries(): CharacterInstance['organInjuries'] {
    this.batchOrganTracks(false);
    const tracks = this.book.tracks;
    const patch = this.fittedSurface;
    if (!tracks || (patch && !this.book.refit)) return detachedOrgans(patch);
    const g = this.a.interior;
    if (g) return internalInjuries(g, tracks, this.book.cells, this.data, this.extras + EXTRA_WOUNDS * 4, this.hidden);
  }

  get woundCells() { return this.book.cells; }

  get faceFit(): FaceFit | undefined {
    if (this.a.def.rig !== 'humanoid' || this.hidden[H.head] || this.standInBones.has(H.head)) return undefined;
    return this.a.interiorFar?.userData.face;
  }

  visorAt(point: THREE.Vector3, radius: number): boolean {
    const fit = this.faceFit;
    return !!fit && lensContact(this.a.model, fit, point, radius);
  }

  get visorCentre(): THREE.Vector3 | undefined {
    const fit = this.faceFit;
    return fit && lensCentre(this.a.model, fit);
  }

  breakFaceGear(bits: number): number {
    const fit = this.faceFit;
    if (!fit) return 0;
    const fresh = bits & ~this.organsGone & wornFaceGear(this.a.model, fit);
    if (!fresh) return 0;
    this.data[this.extras + EXTRA_FIRE * 4 + 6] = this.organsGone | fresh;
    this.skeletonDirty = true;
    this.setLod(this.lod, true);
    return fresh;
  }

  openCranium(centre: THREE.Vector3, half: THREE.Vector3, radius: number, section: boolean, slot: number, roll = 0.5): boolean {
    if (!this.faceFit || !DevFlags.underSkin) return false;
    const bind = this.a.bindPositions[H.head]!;
    const o = newOpenSpec();
    o.shape = section ? OpenShape.section : OpenShape.channel;
    if (section) o.ragged = roll;
    o.cx = centre.x + bind.x; o.cy = centre.y + bind.y; o.cz = centre.z + bind.z;
    o.hx = half.x; o.hy = half.y; o.hz = half.z;
    o.regions = WoundRegion.trunk;
    o.radius = radius;
    o.depth = 2;
    // Negative tags belong to fitted openings. Repeated hits replace their own slot.
    o.tag = -1 - slot;
    const promoted = section && this.headTear?.replaceSection(o.tag, this.a.time.elapsed);
    const replaced = this.opens.removeTag(o.tag);
    const index = this.opens.add(o);
    if (!replaced || promoted) this.startTear(EXTRA_OPEN + OPEN_HEAD_TEXELS + index * OPEN_TEXELS, section ? 'section' : 'channel');
    return this.opened(true);
  }

  get missingTeeth(): number {
    const o = this.extras + EXTRA_TEETH * 4;
    return (this.data[o]! & ROW_MASK) | (this.data[o + 1]! << ROW);
  }

  get chippedTeeth(): number {
    const o = this.extras + EXTRA_TEETH * 4 + 2;
    return (this.data[o]! & ROW_MASK) | ((this.data[o + 1]! & ROW_MASK) << ROW);
  }

  damageTeeth(missing: number, chipped: number): void {
    const o = this.extras + EXTRA_TEETH * 4;
    missing |= this.missingTeeth;
    chipped = (this.chippedTeeth | chipped) & ~missing;
    this.data[o] = (this.data[o]! & ~ROW_MASK) | (missing & ROW_MASK);
    this.data[o + 1] = missing >>> ROW;
    this.data[o + 2] = (this.data[o + 2]! & ~ROW_MASK) | (chipped & ROW_MASK);
    this.data[o + 3] = (this.data[o + 3]! & ~ROW_MASK) | (chipped >>> ROW);
    this.skeletonDirty = true;
  }

  setFacePose(pose?: FacePose): void {
    if (pose && (!this.inside?.visible || !this.fullInside || this.lod !== 0 || !this.faceFit)) pose = undefined;
    if (writeFacePose(this.data, this.extras + EXTRA_TEETH * 4, pose)) this.skeletonDirty = true;
  }

  markFacePart(id: number): void {
    if (id === FacePart.gape || id === FacePart.jaw || id === FacePart.leftEye || id === FacePart.rightEye) this.removeAnatomy(id);
  }

  private removeAnatomy(id: number): void {
    const at = this.extras + EXTRA_FIRE * 4 + 6;
    const prev = this.data[at]! | 0;
    const next = prev | (1 << id);
    if (next === prev) return;
    this.data[at] = next;
    this.skeletonDirty = true;
  }

  /** The organs thrown out of it so far, a bit each (`Organ`). */
  get organsGone(): number {
    return this.data[this.extras + EXTRA_FIRE * 4 + 6]! | 0;
  }

  /** 0..1 ice coverage, for Frost Nova. */
  setFrost(amount: number): void {
    const idx = this.extras + EXTRA_PARAMS * 4 + 3;
    if (Math.abs(this.data[idx]! - amount) <= SURFACE_EPS) return;
    this.data[idx] = amount;
    this.skeletonDirty = true;
  }

  /**
   * Collapses the skin weighted to one bone away without attaching a stand-in prop (e.g. folding the neck bone's skin
   * under a partial head stump that carries its own neck column). Undone at reset. False if hidden or already folded.
   */
  fold(boneIndex: number): boolean {
    const own = this.skeleton.boneInverses;
    if (this.hidden[boneIndex] || own[boneIndex] !== this.a.bindInverses[boneIndex]) return false;
    // The bind inverses are the archetype's, shared by every body: this one gets its own before one is changed.
    const inverses = own === this.a.bindInverses ? own.slice() : own;
    inverses[boneIndex] = new THREE.Matrix4().makeScale(COLLAPSED, COLLAPSED, COLLAPSED).multiply(this.a.bindInverses[boneIndex]!);
    this.skeleton.boneInverses = inverses;
    this.skeletonDirty = true;
    return true;
  }

  /**
   * Folds the skin on one bone away and mounts `prop` there in its place: a stand-in for that part of him, a partial head.
   * The bone stays, so it is still hit, still on the ragdoll, and still comes off or bursts, stand-in and all. Undone at
   * reset. False if that bone is hidden or already stood in for (unless `replace` is true).
   */
  standIn(boneIndex: number, prop: THREE.Object3D, replace = false): boolean {
    if (this.hidden[boneIndex]) return false;
    if (this.standInBones.has(boneIndex)) {
      if (!replace) return false;
      for (let i = this.props.length - 1; i >= 0; i--) {
        const p = this.props[i]!;
        if (p.bone === boneIndex && p.untilReset) {
          p.object.removeFromParent();
          this.props.splice(i, 1);
        }
      }
    }
    this.fold(boneIndex);
    // Whatever else is still on it (a helmet no plate threw off) goes with the skin.
    for (const p of this.props) if (p.bone === boneIndex && p.object.parent === this.bones[boneIndex]) p.object.visible = false;
    this.standInBones.add(boneIndex);
    this.attachProp(boneIndex, prop, true);
    return true;
  }

  hasStandIn(boneIndex: number): boolean {
    return this.standInBones.has(boneIndex);
  }

  /** Set by `CharacterLibrary.outfit`: gives back the grip, muzzle and stance the body was made with. */
  onUndress: (() => void) | null = null;
  /** See `CharacterInstance.brace`. Taken off with the outfit. */
  brace: (() => number) | null = null;

  /** Takes an outfit off: what it hid is the archetype's again. The pool does it on reset, a second outfit before it goes on. */
  undress(): void {
    this.brace = null;
    const undo = this.onUndress;
    if (!undo) return;
    this.onUndress = null;
    undo();
  }

  attachProp(boneIndex: number, prop: THREE.Object3D, untilReset = false): void {
    this.bones[boneIndex]!.add(prop);
    this.props.push({ bone: boneIndex, object: prop, untilReset });
    prop.visible = !this.hidden[boneIndex];
    if (untilReset && this.kitCharred) charKit(prop, true);
  }

  setShadowActive(active: boolean): void {
    if (this.shadowActive === active) return;
    this.shadowActive = active;
    if (this.inside && this.backing) {
      const open = this.backing.visible;
      this.mesh.castShadow = active && !open;
      this.backing.castShadow = active && open;
    } else {
      this.mesh.castShadow = active;
    }
    if (!active) {
      const list = this.shadowProps ?? (this.shadowProps = []);
      list.length = 0;
      for (let i = 0; i < this.props.length; i++) {
        const p = this.props[i]!;
        if (p.object.parent !== this.bones[p.bone]) continue;
        p.object.traverse(o => {
          if ((o as THREE.Mesh).isMesh && o.castShadow) {
            o.castShadow = false;
            list.push(o);
          }
        });
      }
    } else if (this.shadowProps) {
      for (let i = 0; i < this.shadowProps.length; i++) this.shadowProps[i]!.castShadow = true;
      this.shadowProps.length = 0;
    }
  }

  setBonesFrozen(frozen: boolean): void {
    if (this.bonesFrozen === frozen) return;
    this.bonesFrozen = frozen;
    const auto = !frozen;
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i]!;
      b.matrixAutoUpdate = auto;
      if (!auto) b.updateMatrix();
    }
  }

  private headShape?: PressedHead;
  private shaped(g: THREE.BufferGeometry): THREE.BufferGeometry {
    return this.headShape?.of(g) ?? g;
  }

  /** His own head pressed out of shape until he is given back (headPress.ts): all of the faces it has met so far. */
  pressHead(presses: readonly HeadPress[]): boolean {
    if (this.a.def.rig !== 'humanoid' || !hasFlesh(this.a) || this.hidden[H.head] || this.standInBones.has(H.head)) return false;
    this.headShape ??= new PressedHead(H.head, this.a.bindPositions[H.head]!, this.rig.height / 1.85);
    this.headShape.set(presses);
    this.setLod(this.lod, true);
    return true;
  }

  setLod(level: number, force = false): void {
    if (level === this.lod && !force) return;
    this.lod = level;
    if (this.restedSurface && Gore6.aging && DevFlags.bloodMap) this.a.bloodPool?.showPaint(this, this.a.time.elapsed, level === 0);
    this.setBonesFrozen(level >= 3);
    const set = this.activeCaps.size ? this.a.model.lodsWithCaps : this.a.model.lods;
    const i = Math.min(level, set.length - 1);
    const gear = this.organsGone & FACE_GEAR;
    const fit = gear && this.faceFit;
    this.mesh.geometry = this.shaped(fit ? brokenFaceGeometry(this.a.model, set[i]!, fit, gear) : set[i]!);
    // The last LOD indexes welded vertices, so its UVs are meaningless and it paints from vertex colour.
    this.mesh.material = this.skinMaterialFor(i);
    if (this.inside) this.showInside(this.holed ? i : FAR_LOD);
    // Attached props also have baked LODs (e.g. 70% fewer triangles at lod1); swap them alongside the body.
    for (let k = 0; k < this.props.length; k++) {
      const obj = this.props[k]!.object;
      const lods = propLodsMap.get(obj);
      // Keep a helmet's own dents, perforations or molten shape until the next spawn.
      if (lods && lods.length > 1 && !obj.userData.deformed && !(obj as THREE.Mesh).geometry.userData.meltPiece) {
        const g = lods[Math.min(level, lods.length - 1)]!;
        if ((obj as THREE.Mesh).geometry !== g) (obj as THREE.Mesh).geometry = g;
      }
    }
  }

  spawnSevered(boneIndex: number): SeveredLimb {
    const part = this.a.acquireLimb();
    part.pose(this, boneIndex);
    if (this.root.parent) this.root.parent.add(part.root);
    return part;
  }

  /** Copies this instance's surface state onto a severed part, so wounds and burn follow the limb. */
  copySurfaceTo(dst: Float32Array, dstOffset: number, book: SurfaceWoundBook, worn: WearBook, opens?: OpenBook, chain?: Uint8Array): void {
    this.stepBlood();
    dst.set(this.data.subarray(this.extras, this.extras + EXTRA_TEXELS * 4), dstOffset);
    if (Gore4.aging) dst.set(this.data.subarray(this.extras + EXTRA_REOPEN * 4, this.extras + EXTRA_ALL * 4), dstOffset + EXTRA_REOPEN * 4);
    // Pooled blood-map layers belong to the body and may be recycled after it resets.
    dst[dstOffset + EXTRA_BLOOD_MAP * 4] = 0;
    writeFacePose(dst, dstOffset + EXTRA_TEETH * 4);
    book.adopt(this.book, chain, this.a.time.elapsed);
    worn.adopt(this.worn);
    opens?.adopt(this.opens);
  }

  /** The material a baked copy of any body is drawn with (gore/far.ts): it shades from the vertices alone, so one does for all. */
  get farMaterial(): THREE.Material {
    return this.a.farMaterial;
  }

  /**
   * What this body would need to be stood up again exactly as it lies, on another instance: where it is, its pose, what is
   * cut off it, its wounds and blood, and what it wears. For a body about to be baked into the far batch (gore/far.ts).
   */
  snapshot(): CorpseSnapshot {
    this.stepBlood();
    const n = this.bones.length;
    const pose = new Float32Array(n * 7);
    const cut: number[] = [];
    const noCap: number[] = [];
    const folded: number[] = [];
    for (let i = 0; i < n; i++) {
      const b = this.bones[i]!;
      pose[i * 7] = b.position.x; pose[i * 7 + 1] = b.position.y; pose[i * 7 + 2] = b.position.z;
      pose[i * 7 + 3] = b.quaternion.x; pose[i * 7 + 4] = b.quaternion.y; pose[i * 7 + 5] = b.quaternion.z; pose[i * 7 + 6] = b.quaternion.w;
      const parent = this.rig.bones[i]!.parent;
      if (this.hidden[i] && (parent < 0 || !this.hidden[parent])) {
        cut.push(i);
        const cap = this.a.model.capByBone.get(i);
        if (cap && !this.activeCaps.has(this.allBones[cap.parentCap]!)) noCap.push(i);
      }
      if (!this.hidden[i] && this.skeleton.boneInverses[i] !== this.a.bindInverses[i] && !this.standInBones.has(i)) {
        folded.push(i);
      }
    }
    const gear: CorpseSnapshot['gear'] = [];
    const standIns: CorpseSnapshot['standIns'] = [];
    for (const p of this.props) {
      // What has left the bone (a helmet shot off) or gone with a limb is not on the body any more.
      if (p.object.parent !== this.bones[p.bone] || !p.object.visible || this.hidden[p.bone]) continue;
      // A stand-in is this body's alone and leaves the instance at its reset, so it is carried as it is. Gear is the
      // instance's for good: a copy is carried, as a severed limb carries one.
      if (p.untilReset) standIns.push({ bone: p.bone, object: p.object, folds: this.standInBones.has(p.bone) });
      else {
        const clone = cloneGear(p.object);
        clone.layers.set(0);
        // A melting helmet's shape is gore's pooled copy, soon somebody else's: the corpse keeps one of its own.
        const g = (clone as THREE.Mesh).geometry;
        if (g?.userData.meltPiece) {
          const own = g.clone();
          own.userData = {};
          (clone as THREE.Mesh).geometry = own;
        }
        gear.push({ bone: p.bone, object: clone });
      }
    }
    const q = this.root.quaternion;
    const at = this.root.position;
    const snap: CorpseSnapshot = {
      archetype: this.archetype,
      root: Float32Array.of(at.x, at.y, at.z, q.x, q.y, q.z, q.w),
      pose, cut,
      surface: this.data.slice(this.extras, this.extras + EXTRA_TEXELS * 4),
      wounds: this.book.save(this.a.time.elapsed),
      worn: copyWear(this.worn),
      stress: this.stress.slice(),
      torsoTrauma: { ...this.torsoTrauma },
      gear, standIns,
    };
    writeFacePose(snap.surface, EXTRA_TEETH * 4);
    if (Gore4.aging) snap.reopened = saveReopened(this.data, this.extras, this.a.time.elapsed);
    if (Gore6.aging && DevFlags.bloodMap) snap.paint = this.a.bloodPool?.paintOf(this, this.a.time.elapsed);
    if (Gore6.aging) snap.folds = captureEdges(this.inside);
    if (noCap.length > 0) snap.noCap = noCap;
    if (folded.length > 0) snap.folded = folded;
    return snap;
  }

  /** Lays a fresh instance out as `snap` had it. The instance must be as the library gives it: reset. */
  restore(snap: CorpseSnapshot): void {
    this.clearTears();
    this.restedSurface = Gore6.aging;
    this.setBonesFrozen(false);
    this.root.position.set(snap.root[0]!, snap.root[1]!, snap.root[2]!);
    this.root.quaternion.set(snap.root[3]!, snap.root[4]!, snap.root[5]!, snap.root[6]!);
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i]!;
      b.position.set(snap.pose[i * 7]!, snap.pose[i * 7 + 1]!, snap.pose[i * 7 + 2]!);
      b.quaternion.set(snap.pose[i * 7 + 3]!, snap.pose[i * 7 + 4]!, snap.pose[i * 7 + 5]!, snap.pose[i * 7 + 6]!);
    }
    const noCap = snap.noCap ? new Set(snap.noCap) : null;
    for (const bone of snap.cut) this.hideLimb(bone, !noCap?.has(bone));
    this.data.set(snap.surface, this.extras);
    if (Gore4.aging && snap.reopened) this.data.set(snap.reopened, this.extras + EXTRA_REOPEN * 4);
    if (this.organsGone & FACE_GEAR) this.setLod(this.lod, true);
    // Nothing fades a flash on a body nobody is hitting, and the old pooled blood layer may now belong to someone else.
    this.data[this.extras + EXTRA_PARAMS * 4 + 1] = 0;
    this.data[this.extras + EXTRA_BLOOD_MAP * 4] = 0;
    if (Gore6.aging && DevFlags.bloodMap && snap.paint) this.a.bloodPool?.showPaint(this, this.a.time.elapsed, this.lod === 0, snap.paint);
    this.bloodTarget = this.data[this.extras + EXTRA_PARAMS * 4]!;
    this.bloodAt = this.a.time.elapsed;
    this.book.load(snap.wounds, this.a.time.elapsed);
    this.tissueStepAt = -Infinity;
    this.worn.adopt(snap.worn as WearBook);
    this.opens.load();
    this.stress.set(snap.stress);
    if (snap.torsoTrauma) Object.assign(this.torsoTrauma, snap.torsoTrauma);
    this.kitCharred = this.burn >= KIT_CHARS_AT;
    // Its own gear is whatever the last enemy to wear this instance left on it. The body's own is carried in the snapshot.
    for (const p of this.props) p.object.visible = false;
    if (snap.folded) for (const bone of snap.folded) this.fold(bone);
    for (const g of snap.gear) this.attachProp(g.bone, g.object, true);
    for (const g of snap.standIns) {
      if (!g.folds || !this.standIn(g.bone, g.object)) this.attachProp(g.bone, g.object, true);
    }
    if (this.kitCharred) {
      for (const p of this.props) if (p.object.parent === this.bones[p.bone] && p.object.visible) charKit(p.object, true);
    }
    this.skeletonDirty = true;
    this.showWounds();
    if (snap.folds) restoreEdges(this.inside, snap.folds);
    this.root.updateMatrixWorld(true);
  }

  /**
   * The body as it lies, at its coarsest level of detail, written into the far batch's own arrays (gore/far.ts): world
   * positions and normals, and its colour with what the skin shader would have drawn from this instance's texels painted
   * into the vertices, since a baked body has no texels: blood, the stain and the dark of each wound, char. Its gear and
   * stand-ins go in as they hang. Returns nothing written if it does not fit.
   */
  bakeFar(out: FarBuffers, vertex: number, index: number, maxVerts: number, maxIndices: number): { verts: number; indices: number } {
    this.root.updateMatrixWorld(true);
    this.skeleton.update();
    const rig = this.bones.length;
    const skin = bakeSkin({
      a: this.a, bm: this.skeleton.boneMatrices as Float32Array, data: this.data, extras: this.extras, wounds: this.book.count,
      caps: this.activeCaps.size > 0,
      gone: b => !!this.hidden[b]
        || (b < rig && this.skeleton.boneInverses[b] !== this.a.bindInverses[b])
        || (b >= rig && !this.activeCaps.has(this.allBones[b]!)),
    }, out, vertex, index, maxVerts, maxIndices);
    if (skin.indices === 0) return NOTHING;
    // What has left the bone (a helmet shot off) or gone with a limb is not on the body any more.
    _wornProps.length = 0;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i]!;
      if (p.object.parent === this.bones[p.bone] && p.object.visible && !this.hidden[p.bone]) _wornProps.push(p.object);
    }
    const hung = bakeHung(_wornProps, out, vertex + skin.verts, index + skin.indices, maxVerts - skin.verts, maxIndices - skin.indices, skin.burn);
    _wornProps.length = 0;
    return { verts: skin.verts + hung.verts, indices: skin.indices + hung.indices };
  }

  bakePose(bind = false, keepSkinning = false): THREE.BufferGeometry {
    this.root.updateMatrixWorld(true);
    this.skeleton.update();
    const model = this.a.model;
    const A = model.attributes;
    const n = A.position.count;
    const pos = new Float32Array(n * 3);
    const nor = new Float32Array(n * 3);
    const quat = new Float32Array(n * 4);
    const src = A.position.array as Float32Array;
    const nrm = A.normal.array as Int8Array;
    const si = A.skinIndex!.array as Uint8Array;
    const sw = A.skinWeight!.array as Uint8Array;
    // In bind, every bone matrix is the identity: the copy is in the model's own space, as it was baked.
    const bm = bind ? identities(this.skeleton.bones.length) : this.skeleton.boneMatrices as Float32Array;
    const e = new Float64Array(12);
    const live = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      e.fill(0);
      let collapsed = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw[i * 4 + k]! / 255;
        if (w === 0) continue;
        const b = si[i * 4 + k]!;
        const o = b * 16;
        if (this.hidden[b] || (b >= this.bones.length && !this.activeCaps.has(this.allBones[b]!))) collapsed += w;
        e[0] += bm[o]! * w; e[1] += bm[o + 1]! * w; e[2] += bm[o + 2]! * w;
        e[3] += bm[o + 4]! * w; e[4] += bm[o + 5]! * w; e[5] += bm[o + 6]! * w;
        e[6] += bm[o + 8]! * w; e[7] += bm[o + 9]! * w; e[8] += bm[o + 10]! * w;
        e[9] += bm[o + 12]! * w; e[10] += bm[o + 13]! * w; e[11] += bm[o + 14]! * w;
      }
      live[i] = collapsed < 0.5 ? 1 : 0;
      const x = src[i * 3]!, y = src[i * 3 + 1]!, z = src[i * 3 + 2]!;
      pos[i * 3] = e[0]! * x + e[3]! * y + e[6]! * z + e[9]!;
      pos[i * 3 + 1] = e[1]! * x + e[4]! * y + e[7]! * z + e[10]!;
      pos[i * 3 + 2] = e[2]! * x + e[5]! * y + e[8]! * z + e[11]!;
      const nx = nrm[i * 4]! / 127, ny = nrm[i * 4 + 1]! / 127, nz = nrm[i * 4 + 2]! / 127;
      const ox = e[0]! * nx + e[3]! * ny + e[6]! * nz;
      const oy = e[1]! * nx + e[4]! * ny + e[7]! * nz;
      const oz = e[2]! * nx + e[5]! * ny + e[8]! * nz;
      const l = 1 / (Math.hypot(ox, oy, oz) || 1);
      nor[i * 3] = ox * l; nor[i * 3 + 1] = oy * l; nor[i * 3 + 2] = oz * l;
      // Blended matrices are not pure rotations, but normalizing the rotation part is close enough for
      // the object-space normal map, which only needs to land in the right hemisphere of each limb.
      m.set(e[0]!, e[3]!, e[6]!, 0, e[1]!, e[4]!, e[7]!, 0, e[2]!, e[5]!, e[8]!, 0, 0, 0, 0, 1);
      m.decompose(v, q, s);
      quat[i * 4] = q.x; quat[i * 4 + 1] = q.y; quat[i * 4 + 2] = q.z; quat[i * 4 + 3] = q.w;
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('aColor', new THREE.BufferAttribute((A.aColor.array as Uint8Array).slice(), 4, true));
    out.setAttribute('aMat', new THREE.BufferAttribute((A.aMat.array as Uint8Array).slice(), 4, true));
    out.setAttribute('aSkinQuat', new THREE.BufferAttribute(quat, 4));
    if (A.uv) out.setAttribute('uv', new THREE.BufferAttribute((A.uv.array as Uint16Array).slice(), 2, true));
    if (keepSkinning) {
      const rigLen = this.bones.length;
      const outSi = new Uint8Array(n * 4);
      const outSw = new Uint8Array(n * 4);
      const skelMeta = model.meta.skeleton;
      for (let i = 0; i < n; i++) {
        const o = i * 4;
        for (let k = 0; k < 4; k++) {
          let b = si[o + k]!;
          const w = sw[o + k]!;
          while (b >= rigLen && skelMeta[b] && skelMeta[b]!.parent >= 0) b = skelMeta[b]!.parent;
          outSi[o + k] = b < rigLen ? b : 0;
          outSw[o + k] = w;
        }
      }
      out.setAttribute('skinIndex', new THREE.BufferAttribute(outSi, 4, false));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(outSw, 4, true));
    }
    const keep: number[] = [];
    const take = (idx: ArrayLike<number>) => {
      for (let i = 0; i < idx.length; i += 3) {
        const a = idx[i]!, b = idx[i + 1]!, c = idx[i + 2]!;
        if (live[a] && live[b] && live[c]) keep.push(a, b, c);
      }
    };
    take(model.indices);
    if (this.activeCaps.size && model.capIndices) take(model.capIndices);
    out.setIndex(keep);
    return out;
  }

  /**
   * CPU-skinned copy of the internal anatomy (bones, organs, coiled bowel, skull, jaw, teeth, brain) in world space
   * for katana plane slicing. Skips outer muscle sleeves, dormant fracture shards, hidden/folded bones, already-taken
   * organs, any organs or brain about to spill out on separation, and uncut hand/foot/far-limb bones outside cavity
   * sightline (preventing finger/toe bone poke-through on intact gloves/boots and speeding up cuts).
   */
  bakeInteriorPose(opts?: {
    far?: boolean;
    skipOrgans?: number;
    skipBrain?: boolean;
    planePoint?: THREE.Vector3;
    planeNormal?: THREE.Vector3;
    /**
     * Several cut planes (a katana execution's many-plane cut, gore/sliced.ts): a bone is culled only when every plane
     * would cull it on its own. Takes the place of `planePoint`/`planeNormal`.
     */
    planes?: readonly { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 }[];
    keepSkinning?: boolean;
  }): THREE.BufferGeometry | null {
    if (this.a.def.rig !== 'humanoid') return null;
    const srcGeo = (opts?.far && this.a.interiorFar) || this.a.interior;
    if (!srcGeo) return null;
    const posAttr = srcGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    const nrmAttr = srcGeo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const siAttr = srcGeo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const swAttr = srcGeo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    const tintAttr = srcGeo.getAttribute('aTint') as THREE.BufferAttribute | undefined;
    const idxAttr = srcGeo.getIndex();
    if (!posAttr || !nrmAttr || !siAttr || !swAttr || !tintAttr || !idxAttr) return null;

    this.root.updateMatrixWorld(true);
    this.skeleton.update();

    const n = posAttr.count;
    const src = posAttr.array as Float32Array;
    const nrm = nrmAttr.array as Int8Array;
    const si = siAttr.array as Uint8Array;
    const sw = swAttr.array as Uint8Array;
    const tint = tintAttr.array as Uint8Array;
    const bm = this.skeleton.boneMatrices as Float32Array;
    const rigLen = this.bones.length;
    const missing = this.missingTeeth, chipped = this.chippedTeeth;
    const fibre = srcGeo.getAttribute('aFibre'), inward = srcGeo.getAttribute('aIn');
    const toothBit = (i: number, sub: number) => 1 << ((sub === FacePart.jaw ? ROW : 0) + fibre.getZ(i));
    const skipMask = this.organsGone | (opts?.skipOrgans ?? 0) | (opts?.skipBrain ? (1 << Organ.brain) : 0);

    // Per-bone extremity & cavity-sightline culling when a cut plane is provided:
    // - handL/R, footL/R: excluded unless the cut plane actually passes through the hand/foot (<= 0.02*scale & |d0| <= 0.18*scale)
    // - uncut limb shafts: excluded outside sightline (foreArm/shin > 0.25*scale, upperArm/thigh > 0.35*scale)
    // - faraway sealed cavities: neck/head culled on lower cuts (> 0.38*scale); hips/spine/chest culled on head/shin cuts (> 0.55*scale)
    const culledBone = new Uint8Array(rigLen);
    const extremityBone = new Uint8Array(rigLen);
    const planeList = opts?.planes && opts.planes.length > 0
      ? opts.planes
      : opts?.planePoint && opts?.planeNormal ? [{ point: opts.planePoint, normal: opts.planeNormal }] : [];
    let pnx = 0, pny = 1, pnz = 0, pOff = 0, slabReach = Infinity;
    // Many planes: a bone stays unless every plane culls it (`allCulled` counts the planes that did).
    const allCulled = planeList.length > 1 ? new Uint8Array(rigLen) : null;
    for (let pi = 0; pi < planeList.length; pi++) {
      if (allCulled) culledBone.fill(0);
      const plane = planeList[pi]!;
      const scale = this.rig.height / 1.85;
      const pLen = plane.normal.length();
      pnx = pLen > 1e-6 ? plane.normal.x / pLen : 0;
      pny = pLen > 1e-6 ? plane.normal.y / pLen : 1;
      pnz = pLen > 1e-6 ? plane.normal.z / pLen : 0;
      pOff = pnx * plane.point.x + pny * plane.point.y + pnz * plane.point.z;
      slabReach = 0.24 * scale;
      const extReach = 0.18 * scale;
      const extHit = 0.02 * scale;
      const boneSegDist = (b: number): { d0: number; segDist: number } => {
        const mw = this.bones[b]!.matrixWorld;
        const me = mw.elements;
        const d0 = me[12]! * pnx + me[13]! * pny + me[14]! * pnz - pOff;
        let segDist = Math.abs(d0);
        const hit = this.rig.bones[b]?.hit;
        if (hit) {
          v.set(hit.to[0], hit.to[1], hit.to[2]).applyMatrix4(mw);
          const d1 = v.x * pnx + v.y * pny + v.z * pnz - pOff;
          segDist = (d0 > 0) !== (d1 > 0) ? 0 : Math.min(Math.abs(d0), Math.abs(d1));
        }
        return { d0, segDist };
      };
      for (const b of [H.handL, H.handR, H.footL, H.footR]) {
        if (b >= rigLen) continue;
        extremityBone[b] = 1;
        const { d0, segDist } = boneSegDist(b);
        if (Math.abs(d0) > extReach || segDist > extHit) culledBone[b] = 1;
      }
      for (const b of [H.foreArmL, H.foreArmR, H.shinL, H.shinR]) {
        if (b >= rigLen) continue;
        if (boneSegDist(b).segDist > 0.25 * scale) culledBone[b] = 1;
      }
      for (const b of [H.upperArmL, H.upperArmR, H.thighL, H.thighR]) {
        if (b >= rigLen) continue;
        if (boneSegDist(b).segDist > 0.35 * scale) culledBone[b] = 1;
      }
      for (const b of [H.neck, H.head]) {
        if (b >= rigLen) continue;
        if (boneSegDist(b).segDist > 0.38 * scale) culledBone[b] = 1;
      }
      for (const b of [H.hips, H.spine, H.chest]) {
        if (b >= rigLen) continue;
        if (boneSegDist(b).segDist > 0.55 * scale) culledBone[b] = 1;
      }
      // On a pure cranial cut (plane crosses head while neck base & chest remain sealed below it), cull the sealed
      // trunk, neck & arm bones so top ribs / sternum / lungs never poke through an intact armored collar.
      const headSeg = H.head < rigLen ? boneSegDist(H.head) : null;
      const neckSeg = H.neck < rigLen ? boneSegDist(H.neck) : null;
      const chestSeg = H.chest < rigLen ? boneSegDist(H.chest) : null;
      if (headSeg && neckSeg && chestSeg && headSeg.segDist <= 0.02 * scale && Math.abs(neckSeg.d0) > 0.08 * scale && chestSeg.segDist > 0.15 * scale) {
        for (const b of [H.hips, H.spine, H.chest, H.neck, H.upperArmL, H.upperArmR, H.foreArmL, H.foreArmR]) {
          if (b < rigLen) culledBone[b] = 1;
        }
      }
      if (allCulled) for (let b = 0; b < rigLen; b++) allCulled[b]! += culledBone[b]!;
    }
    if (allCulled) for (let b = 0; b < rigLen; b++) culledBone[b] = allCulled[b] === planeList.length ? 1 : 0;

    const table = interiorSliceTable(srcGeo);
    if (!table || table.index.length === 0) return null;

    // Keep the cheap model on far cuts. On a near cut an injured organ
    // replaces its shared copy only if the regular culling rules accept it.
    // A slice may be the first exposure of a single small puncture.
    if (!opts?.far && this.inside && this.lod === 0 && this.book.tracks && (!this.book.displayTracks || this.book.collectingTracks)) {
      this.book.exposeTracks();
      this.showInside(this.lod);
    }
    const patch = opts?.far ? undefined : this.fittedSurface;
    const ribs = patch?.userData.ribs ?? 0;
    let replaceRibs = false;
    const lined = patch?.userData.linedOrgans ?? 0;
    let replace = 0;

    // Pass 1: mark live vertices & remap only surviving triangles into compact [0..liveCount) arrays.
    const tVerts = table.verts;
    const tIdx = table.index;
    const tn = tVerts.length;
    if (intLive.length < tn) intLive = new Uint8Array(tn);
    if (intSlot.length < tn) intSlot = new Int32Array(tn);
    const live = intLive;
    const slot = intSlot;
    for (let k = 0; k < tn; k++) {
      live[k] = 0;
      slot[k] = -1;
      const i = tVerts[k]!;
      const t4 = i * 4;
      const code = tint[t4 + 3]!;
      const part = code & 7;
      const sub = code >> 3;
      if (missing && part === Part.tooth && (missing & toothBit(i, sub))) continue;
      if (part === Part.bone && sub === FacePart.lining) continue; // Blade cuts build a separate skull lining.
      if ((part === Part.organ || (part !== Part.shard && sub === FacePart.jaw)) && sub > 0 && ((skipMask >> sub) & 1) === 1) continue;

      let collapsed = 0;
      let culledW = 0;
      let extCulledW = 0;
      for (let j = 0; j < 4; j++) {
        const w8 = sw[t4 + j]!;
        if (w8 === 0) continue;
        const b = si[t4 + j]!;
        const w = w8 / 255;
        if (this.hidden[b] || (b < rigLen && this.skeleton.boneInverses[b] !== this.a.bindInverses[b])) collapsed += w;
        if (b < rigLen && culledBone[b] === 1) {
          culledW += w;
          if (extremityBone[b] === 1) extCulledW += w;
        }
      }
      if (collapsed >= 0.5 || culledW >= 0.5 || extCulledW > 0.25) continue;
      if (ribs && part === Part.bone && !sub && fibre.getY(i) <= -7 && (ribs & (1 << -fibre.getY(i)))) {
        replaceRibs = true;
        continue;
      }
      if (lined && part === Part.organ && (lined & (1 << sub))) {
        replace |= 1 << sub;
        continue;
      }
      live[k] = 1;
    }

    const sections = replace ? (patch!.userData.organSpans as OrganSpan[]).filter(s => replace & (1 << s.id)) : [];
    if (replaceRibs) sections.push(patch!.userData.ribSpan);
    const idxLen = tIdx.length;
    const capacity = idxLen + sections.reduce((n,s) => n + s.length, 0);
    if (intKeep.length < capacity) intKeep = new Uint32Array(capacity);
    const keep = intKeep;
    let write = 0;
    let liveCount = 0;
    for (let i = 0; i < idxLen; i += 3) {
      const a = tIdx[i]!, b = tIdx[i + 1]!, c = tIdx[i + 2]!;
      if (!live[a] || !live[b] || !live[c]) continue;
      let sa = slot[a]!;
      if (sa < 0) slot[a] = sa = liveCount++;
      let sb = slot[b]!;
      if (sb < 0) slot[b] = sb = liveCount++;
      let sc = slot[c]!;
      if (sc < 0) slot[c] = sc = liveCount++;
      keep[write++] = sa;
      keep[write++] = sb;
      keep[write++] = sc;
    }
    const baseCount = liveCount;
    for (const s of sections) liveCount += s.count;
    if (liveCount === 0) return null;

    // Pass 2: transform only the compact surviving vertices.
    const pos = new Float32Array(liveCount * 3);
    const nor = new Float32Array(liveCount * 3);
    const col = new Float32Array(liveCount * 3);
    const parts = new Uint8Array(liveCount);
    const keepSkin = opts?.keepSkinning === true;
    const outSi = keepSkin ? new Uint8Array(liveCount * 4) : null;
    const outSw = keepSkin ? new Uint8Array(liveCount * 4) : null;
    const e = farE;

    for (let k = 0; k < tn; k++) {
      const dst = slot[k]!;
      if (dst < 0) continue;
      const i = tVerts[k]!;
      const t4 = i * 4;
      const code = tint[t4 + 3]!;
      const part = code & 7;
      const sub = code >> 3;
      parts[dst] = part;

      const d3 = dst * 3;
      const i3 = i * 3;
      const x = src[i3]!;
      let y = src[i3 + 1]!, z = src[i3 + 2]!;
      if (part === Part.tooth && chipped && (chipped & toothBit(i, sub))) y += inward.getY(i);
      if (sub === FacePart.jaw && (this.organsGone & (1 << FacePart.gape))) {
        y += fibre.getX(i);
        z += fibre.getY(i);
      }
      const nx = nrm[t4]! / 127, ny = nrm[t4 + 1]! / 127, nz = nrm[t4 + 2]! / 127;

      const w1 = sw[t4 + 1]!, w2 = sw[t4 + 2]!, w3 = sw[t4 + 3]!;
      let ox: number, oy: number, oz: number;
      if (w1 === 0 && w2 === 0 && w3 === 0) {
        // Fast path for single-bone interior vertices (bones, teeth, most organs/guts).
        const b = si[t4]!;
        const o = b * 16;
        const m0 = bm[o]!, m1 = bm[o + 1]!, m2 = bm[o + 2]!;
        const m4 = bm[o + 4]!, m5 = bm[o + 5]!, m6 = bm[o + 6]!;
        const m8 = bm[o + 8]!, m9 = bm[o + 9]!, m10 = bm[o + 10]!;
        pos[d3] = m0 * x + m4 * y + m8 * z + bm[o + 12]!;
        pos[d3 + 1] = m1 * x + m5 * y + m9 * z + bm[o + 13]!;
        pos[d3 + 2] = m2 * x + m6 * y + m10 * z + bm[o + 14]!;
        ox = m0 * nx + m4 * ny + m8 * nz;
        oy = m1 * nx + m5 * ny + m9 * nz;
        oz = m2 * nx + m6 * ny + m10 * nz;
        if (outSi && outSw) {
          const d4 = dst * 4;
          outSi[d4] = b < rigLen ? b : 0;
          outSw[d4] = 255;
        }
      } else {
        e.fill(0);
        const d4 = dst * 4;
        for (let j = 0; j < 4; j++) {
          const w8 = sw[t4 + j]!;
          if (w8 === 0) continue;
          const b = si[t4 + j]!;
          const w = w8 / 255;
          const o = b * 16;
          e[0] += bm[o]! * w; e[1] += bm[o + 1]! * w; e[2] += bm[o + 2]! * w;
          e[3] += bm[o + 4]! * w; e[4] += bm[o + 5]! * w; e[5] += bm[o + 6]! * w;
          e[6] += bm[o + 8]! * w; e[7] += bm[o + 9]! * w; e[8] += bm[o + 10]! * w;
          e[9] += bm[o + 12]! * w; e[10] += bm[o + 13]! * w; e[11] += bm[o + 14]! * w;
          if (outSi && outSw) {
            outSi[d4 + j] = b < rigLen ? b : 0;
            outSw[d4 + j] = w8;
          }
        }
        pos[d3] = e[0]! * x + e[3]! * y + e[6]! * z + e[9]!;
        pos[d3 + 1] = e[1]! * x + e[4]! * y + e[7]! * z + e[10]!;
        pos[d3 + 2] = e[2]! * x + e[5]! * y + e[8]! * z + e[11]!;
        ox = e[0]! * nx + e[3]! * ny + e[6]! * nz;
        oy = e[1]! * nx + e[4]! * ny + e[7]! * nz;
        oz = e[2]! * nx + e[5]! * ny + e[8]! * nz;
      }

      const invL = 1 / (Math.hypot(ox, oy, oz) || 1);
      nor[d3] = ox * invL;
      nor[d3 + 1] = oy * invL;
      nor[d3 + 2] = oz * invL;

      // Lift linear RGB per tissue so bone ivory, teeth, organs, coiled bowel and brain separate crisply against the dark cavity wall.
      let r = tint[t4]! / 255;
      let g = tint[t4 + 1]! / 255;
      let b = tint[t4 + 2]! / 255;
      if (part === Part.bone) {
        r *= 1.18; g *= 1.15; b *= 1.10;
      } else if (part === Part.tooth) {
        r *= 1.18; g *= 1.16; b *= 1.12;
      } else if (part === Part.gut) {
        r *= 1.42; g *= 1.48; b *= 1.50;
      } else if (part === Part.organ) {
        if (sub === Organ.brain) {
          r *= 1.40; g *= 1.55; b *= 1.58;
        } else if (sub === Organ.liver) {
          r *= 2.15; g *= 2.05; b *= 1.95;
        } else if (sub === Organ.heart) {
          r *= 1.90; g *= 1.85; b *= 1.85;
        } else if (sub === Organ.lungL || sub === Organ.lungR) {
          r *= 1.55; g *= 1.55; b *= 1.65;
        } else if (sub === Organ.stomach) {
          r *= 1.50; g *= 1.55; b *= 1.60;
        } else {
          r *= 1.15; g *= 1.15; b *= 1.15;
        }
      }
      col[d3] = r > 1 ? 1 : r;
      col[d3 + 1] = g > 1 ? 1 : g;
      col[d3 + 2] = b > 1 ? 1 : b;
    }

    if (sections.length) write = writeSliceOrgans(patch!, sections, bm, baseCount, write, keep, pos, nor, col, parts, outSi, outSw);
    if (planeList.length > 0) {
      let filtered = 0;
      for (let i = 0; i < write; i += 3) {
        const a = keep[i]!, b = keep[i + 1]!, c = keep[i + 2]!;
        const a3 = a * 3, b3 = b * 3, c3 = c * 3;
        // Near any of the planes (one plane: the plane worked out above).
        let near = false;
        for (let pi = 0; pi < planeList.length && !near; pi++) {
          if (planeList.length > 1) {
            const pl = planeList[pi]!;
            const len = pl.normal.length() || 1;
            pnx = pl.normal.x / len; pny = pl.normal.y / len; pnz = pl.normal.z / len;
            pOff = pnx * pl.point.x + pny * pl.point.y + pnz * pl.point.z;
          }
          const da = Math.abs(pos[a3]! * pnx + pos[a3 + 1]! * pny + pos[a3 + 2]! * pnz - pOff);
          const db = Math.abs(pos[b3]! * pnx + pos[b3 + 1]! * pny + pos[b3 + 2]! * pnz - pOff);
          const dc = Math.abs(pos[c3]! * pnx + pos[c3 + 1]! * pny + pos[c3 + 2]! * pnz - pOff);
          near = da <= slabReach || db <= slabReach || dc <= slabReach;
        }
        if (near) {
          keep[filtered++] = a;
          keep[filtered++] = b;
          keep[filtered++] = c;
        }
      }
      write = filtered;
      if (write === 0) return null;
    }

    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    out.setAttribute('aPart', new THREE.BufferAttribute(parts, 1));
    if (outSi && outSw) {
      out.setAttribute('skinIndex', new THREE.BufferAttribute(outSi, 4, false));
      out.setAttribute('skinWeight', new THREE.BufferAttribute(outSw, 4, true));
    }
    if (liveCount <= 65535) {
      const small = new Uint16Array(write);
      for (let i = 0; i < write; i++) small[i] = keep[i]!;
      out.setIndex(new THREE.BufferAttribute(small, 1));
    } else {
      out.setIndex(new THREE.BufferAttribute(keep.slice(0, write), 1));
    }
    out.userData.sourceGeometry = srcGeo;
    return out;
  }

  /** Called by the library. Restores the pristine pose and surface. */
  reset(): void {
    this.headShape?.set([]);
    this.strippedLimbs.clear();
    this.restedSurface = false;
    this.torsoTrauma.energy = this.torsoTrauma.at = 0;
    this.torsoTrauma.opened = false;
    this.torsoTrauma.hb = -1;
    this.torsoTrauma.spots = this.torsoTrauma.load = undefined;
    this.torsoTrauma.worse = this.torsoTrauma.we = 0;
    this.torsoTrauma.wf = -1;
    this.fullInside = true;
    this.tissueStepAt = -Infinity;
    this.setBonesFrozen(false);
    this.setShadowActive(true);
    for (const cap of this.activeCaps) {
      cap.removeFromParent();
      cap.scale.setScalar(COLLAPSED);
      cap.updateMatrixWorld(true);
    }
    this.activeCaps.clear();
    for (let i = 0; i < this.bones.length; i++) {
      const b = this.bones[i]!;
      b.scale.setScalar(1);
      b.quaternion.identity();
      const p = this.rig.bones[i]!.parent;
      if (p >= 0) b.position.copy(this.a.bindPositions[i]!).sub(this.a.bindPositions[p]!);
      else b.position.copy(this.a.bindPositions[i]!);
    }
    this.hidden.fill(0);
    this.skeleton.boneInverses = this.a.bindInverses;
    this.standInBones.clear();
    this.severed.clear();
    this.bloodTarget = this.bloodAt = 0;
    this.book.clear();
    this.worn.clear();
    this.opens.clear();
    this.breaks.reset();
    this.stress.fill(0);
    this.mesh.castShadow = true;
    if (this.inside) this.showInside(FAR_LOD);
    this.a.bloodPool?.release(this);
    this.data.fill(0, this.extras, this.extras + EXTRA_DRAW * 4);
    this.cavHeight.fill(0);
    this.cavSlow.fill(1);
    this.cavLive = 0;
    this.ringHead = 0;
    this.clearTears();
    this.data[this.extras + EXTRA_INFO * 4 + 1] = Math.random() * 64;
    this.kitCharred = false;
    this.restoreHeadgear();
    for (let i = this.props.length - 1; i >= 0; i--) {
      const p = this.props[i]!;
      clearDecalAnchor(p.object);
      if (p.untilReset) {
        p.object.removeFromParent();
        this.props.splice(i, 1);
        continue;
      }
      charKit(p.object, false);
      p.object.visible = true;
      p.object.layers.set(0);
      const lods = propLodsMap.get(p.object);
      if (lods && lods.length > 0) (p.object as THREE.Mesh).geometry = lods[0]!;
    }
    this.mesh.geometry = this.a.model.lods[0]!;
    this.veil = null;
    this.mesh.material = this.a.material;
    this.mesh.visible = true;
    this.lod = 0;
    this.anim.reset();
    this.undress();
    this.root.position.set(0, 0, 0);
    this.root.rotation.set(0, 0, 0);
    this.root.scale.set(1, 1, 1);
    this.root.visible = true;
    this.skeletonDirty = true;
    this.boneTextureUploaded = false;
    this.lastPoseSum = Number.NaN;
    this.installSkeletonUpdate();
  }

  release(): void {
    this.epoch++;
    this.releaseHook?.(this);
  }

  /** Counts up each time it is given back, so whatever still holds on to it (a planted charge, weapons/hold.ts) can tell. */
  epoch = 0;

  /** Set by the library. */
  releaseHook: ((c: Character) => void) | null = null;
}

/** A limb in flight. Pooled per archetype, with its own skeleton sharing the character's vertex data. */
export class SeveredPart implements SeveredLimb {
  readonly root = new THREE.Group();
  readonly mesh: THREE.SkinnedMesh;
  readonly bones: THREE.Bone[];
  readonly allBones: THREE.Bone[];
  readonly skeleton: THREE.Skeleton;
  live = false;
  /** As the body's: counts up each time the limb is given back. */
  epoch = 0;
  releaseHook: ((p: SeveredPart) => void) | null = null;

  private readonly extras: number;
  private readonly data: Float32Array;
  private readonly book: SurfaceWoundBook;
  private readonly worn: WearBook;
  private readonly opens: OpenBook;
  private inside: THREE.SkinnedMesh | null = null;
  private backing: THREE.SkinnedMesh | null = null;
  private clones: THREE.Object3D[] = [];
  private kitCharred = false;
  private rootIndex = 0;
  private readonly chain: Uint8Array;
  private readonly cullSphere: PropertyDescriptor;
  private skeletonDirty = true;
  private boneTextureUploaded = false;
  private lastPoseSum = Number.NaN;

  constructor(private readonly a: ArchetypeData) {
    this.allBones = makeBones(a);
    this.bones = this.allBones.slice(0, a.model.meta.rigBoneCount);
    this.chain = new Uint8Array(this.allBones.length);
    const { skeleton, extras } = makeSkeleton(this.allBones, a.bindInverses);
    this.skeleton = skeleton;
    this.extras = extras;
    this.data = skeleton.boneMatrices as Float32Array;
    this.installSkeletonUpdate();
    this.mesh = new THREE.SkinnedMesh(a.model.lods[0]!, a.material);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = true;
    this.root.add(this.mesh);
    this.mesh.bind(skeleton, new THREE.Matrix4());
    // Follow the severed chain's active root bone so off-screen limbs are frustum-culled accurately.
    const sphere = new THREE.Sphere();
    const past = a.rig.height * REACH_PAST_JOINT, most = a.rig.height * 0.75;
    const mesh = this.mesh;
    this.cullSphere = {
      configurable: true,
      get: () => {
        const b = this.bones[this.rootIndex]!.matrixWorld.elements, w = mesh.matrixWorld.elements;
        let far = 0;
        for (let i = 0; i < this.bones.length; i++) {
          if (!this.chain[i]) continue;
          const e = this.bones[i]!.matrixWorld.elements;
          far = Math.max(far, Math.hypot(e[12]! - b[12]!, e[13]! - b[13]!, e[14]! - b[14]!));
        }
        sphere.radius = Math.min(most, far + past);
        const dx = b[12]! - w[12]!, dy = b[13]! - w[13]!, dz = b[14]! - w[14]!;
        sphere.center.set(dx * w[0]! + dy * w[1]! + dz * w[2]!, dx * w[4]! + dy * w[5]! + dz * w[6]!, dx * w[8]! + dy * w[9]! + dz * w[10]!);
        return sphere;
      },
    };
    Object.defineProperty(mesh, 'boundingSphere', this.cullSphere);
    this.book = new SurfaceWoundBook(this.data, this.extras + EXTRA_WOUNDS * 4, count => {
      this.data[this.extras + EXTRA_INFO * 4] = count;
      this.skeletonDirty = true;
    }, a, undefined, this.bones);
    this.worn = new WearBook(this.data, this.extras + EXTRA_WEAR * 4, most => {
      this.data[this.extras + EXTRA_INFO * 4 + 3] = most;
      this.skeletonDirty = true;
    });
    this.opens = new OpenBook(this.data, this.extras + EXTRA_OPEN * 4, () => {
      this.skeletonDirty = true;
    });
    // Where the face begins, for the burnt face that keeps its mask (anatomy/open.ts, `BurntFace`).
    if (a.def.rig === 'humanoid') this.opens.neck = a.bindPositions[H.neck]!.y;
  }

  private skeletonUpdateFn: (() => void) | null = null;

  private installSkeletonUpdate(): void {
    if (!this.skeletonUpdateFn) {
      const skel = this.skeleton;
      const bones = this.allBones;
      this.skeletonUpdateFn = () => {
        if (this.book.stepTissue(this.a.time.elapsed)) this.skeletonDirty = true;
        const sum = poseSum(bones);
        if (this.skeletonDirty || !this.boneTextureUploaded || sum !== this.lastPoseSum) {
          this.skeletonDirty = false;
          this.boneTextureUploaded = true;
          this.lastPoseSum = sum;
          protoSkeletonUpdate.call(skel);
        }
        if (this.inside?.children.length) stepEdges(this.inside, this.a.time.elapsed);
      };
    }
    this.skeleton.update = this.skeletonUpdateFn;
  }

  wound(hit: WoundHit): void {
    const bone = this.bones[hit.bone];
    if (!bone) return;
    placeWound(this.a, this.book, bone, hit.bone, hit);
    if (Gore4.aging) reopen(this.data, this.extras, spec, this.a.time.elapsed);
    this.skeletonDirty = true;
    this.showWounds();
  }

  pressTissue(bone: number, point: THREE.Vector3, inward: THREE.Vector3, drag: THREE.Vector3, load: number, seconds = 0): boolean {
    if (!this.inside?.visible || !this.root.visible || !this.root.parent ||
        !this.book.press(this.a.time.elapsed, bone, point, inward, drag, load, seconds)) return false;
    this.skeletonDirty = true;
    return true;
  }

  get woundCells() { return this.book.cells; }

  loosePatch(): Island | undefined {
    if (!hasFlesh(this.a) || this.a.def.rig !== 'humanoid') return;
    const patch = this.book.loosePatch();
    if (patch && this.opens.canLift(islandSpec(patch))) return patch;
  }

  liftPatch(patch: Island): boolean {
    if (!Gore6.islands || !hasFlesh(this.a) || this.a.def.rig !== 'humanoid') return false;
    const opening = islandSpec(patch);
    if (!this.opens.canLift(opening)) return false;
    this.opens.add(opening);
    return this.opened(true);
  }

  /** As the body's (`Character.stripLimb`): a loose limb can be stripped, bored and opened too. */
  stripLimb(boneIndex: number, worldPoint: THREE.Vector3, half: number, depth: number = OpenDepth.toBone, char = 0): boolean {
    const band = SEGMENT_END[boneIndex] !== undefined;
    return this.opened(placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, band ? OpenShape.band : OpenShape.patch, worldPoint, null, half, depth, char, 0.85));
  }

  boreThrough(boneIndex: number, worldPoint: THREE.Vector3, worldDir: THREE.Vector3, radius: number, char = 0, depth: number = OpenDepth.through): boolean {
    return this.opened(placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, OpenShape.bore, worldPoint, worldDir, radius, depth, char, 0.6));
  }

  openPatch(boneIndex: number, worldPoint: THREE.Vector3, radius: number, depth: number = OpenDepth.toMuscle, char = 0): boolean {
    return this.opened(placeOpening(this.a, this.opens, this.bones[boneIndex], boneIndex, OpenShape.patch, worldPoint, null, radius, depth, char, 0.8));
  }

  private opened(did: boolean): boolean {
    if (did) {
      this.skeletonDirty = true;
      this.showWounds();
    }
    return did;
  }

  isFractured(bone: number): boolean {
    return (this.data[this.extras + EXTRA_INFO * 4 + 2]! / 2 ** bone) % 2 >= 1;
  }

  private showWounds(): void {
    if (this.book.count === 0 && this.worn.most <= 0 && this.burnThrough <= 0 && !this.opens.any) return;
    const holed = this.book.open > 0 || this.opens.any;
    this.mesh.material = holed ? this.a.woundDiscardMaterial : this.a.woundMaterial;
    if (!holed || !hasFlesh(this.a)) return;
    const interior = insideGeometry(this.a, 0, this.opens, this.book);
    const geometry = limbInterior(interior, this.rootIndex, this.chain);
    if (!this.inside) {
      this.inside = makeInside(this.a, this.skeleton, geometry);
      this.backing = makeBacking(this.a, this.mesh.geometry, this.skeleton);
      this.backing.castShadow = this.mesh.castShadow;
      this.inside.frustumCulled = true;
      this.backing.frustumCulled = true;
      Object.defineProperty(this.inside, 'boundingSphere', this.cullSphere);
      Object.defineProperty(this.backing, 'boundingSphere', this.cullSphere);
      this.root.add(this.inside, this.backing);
    }
    this.showInside(geometry, interior);
  }

  private showInside(geometry: THREE.BufferGeometry | null, interior?: THREE.BufferGeometry): void {
    const on = geometry !== null;
    const casts = this.mesh.castShadow || this.backing!.castShadow;
    this.inside!.visible = on;
    if (geometry) this.inside!.geometry = geometry;
    this.backing!.visible = on;
    this.backing!.geometry = this.mesh.geometry;
    this.mesh.castShadow = casts && !on;
    this.backing!.castShadow = casts && on;
    fitTears(this.inside!, this.mesh.geometry, this.book, this.data, this.extras + EXTRA_WOUNDS * 4, on, undefined, interior);
    this.solidOn = on;
    if (!on && this.flesh.mesh) this.flesh.mesh.visible = false;
    if (this.a.def.rig === 'humanoid') fleshDue(this);
  }

  private solidOn = false;

  fitSolidNow(): boolean {
    return !this.inside || fitFlesh(this.flesh, this.inside, this.mesh.geometry, this.inside.geometry, this.a.fleshMaterial, this.data, this.extras, this.solidOn ? 0 : 3);
  }

  get fleshSource() { return this.a.flapMaterial ? { skin: this.mesh.geometry, hidden: undefined, material: this.a.flapMaterial } : undefined; }

  /** The solid edges of what is open on it now (anatomy/flesh). */
  readonly flesh = newFleshFit();

  /** As the body's: the limb goes on burning after it has left it. */
  setBurn(amount: number): void {
    const idx = this.extras + EXTRA_PARAMS * 4 + 2;
    if (Math.abs(this.data[idx]! - amount) > SURFACE_EPS) {
      this.data[idx] = amount;
      this.skeletonDirty = true;
    }
    const kit = amount >= KIT_CHARS_AT;
    if (kit === this.kitCharred) return;
    this.kitCharred = kit;
    for (const c of this.clones) charKit(c, kit);
  }

  get burn(): number {
    return this.data[this.extras + EXTRA_PARAMS * 4 + 2]!;
  }

  setEmber(heat: number): void {
    const idx = this.extras + EXTRA_FIRE * 4 + 4;
    if (Math.abs(this.data[idx]! - heat) <= SURFACE_EPS) return;
    this.data[idx] = heat;
    this.skeletonDirty = true;
  }

  setBurnThrough(amount: number): void {
    if (!hasFlesh(this.a)) return;
    const idx = this.extras + EXTRA_FIRE * 4 + 5;
    if (Math.abs(this.data[idx]! - amount) <= SURFACE_EPS) return;
    this.data[idx] = amount;
    this.skeletonDirty = true;
    if (amount > 0) this.showWounds();
  }

  get burnThrough(): number {
    return this.data[this.extras + EXTRA_FIRE * 4 + 5]!;
  }

  /** As the body's: the blood on a limb dries where it lies. */
  setDry(amount: number): void {
    const idx = this.extras + EXTRA_FIRE * 4 + 7;
    if (Math.abs(this.data[idx]! - amount) <= SURFACE_EPS) return;
    this.data[idx] = amount;
    this.skeletonDirty = true;
  }

  restSurface(near = true): void {
    if (!Gore6.aging || !DevFlags.bloodMap || !this.a.bloodPool) return;
    this.a.bloodPool.remember(this);
    this.a.bloodPool.showPaint(this, this.a.time.elapsed, near);
  }

  settleEdges(): boolean { return settleEdges(this.inside, this.a.time.elapsed); }

  dryAt({ point: p, normal: n, mask }: SurfaceImpact): number {
    return drynessAt(this.data, this.extras, this.a.time.elapsed, mask, p.x, p.y, p.z, -n.x, -n.y, -n.z);
  }

  /** Loose pieces can borrow a layer for a loaded contact or a retained stain.
   * A recycled layer must stop being sampled even on a frozen skeleton. */
  setBloodMapLayer(layer: number): void {
    const i = this.extras + EXTRA_BLOOD_MAP * 4;
    this.data.fill(0, i, i + 3);
    this.data[i] = hasFlesh(this.a) ? layer : 0;
    this.skeletonDirty = true;
  }

  /** The same unskinned outfit material the original body's torn strips use. */
  get skinMaterial(): THREE.Material {
    return this.a.material;
  }

  /** The material a baked copy of this piece is drawn with (gore/far.ts), as a body's. */
  get farMaterial(): THREE.Material {
    return this.a.farMaterial;
  }

  /**
   * The piece as it lies, at its coarsest level of detail, written into a far batch's arrays, with what hangs on it: how a
   * loose limb at rest is drawn once it is one of many (gore/far.ts, `Gore.bakeLimb`). A bone folded into the cut has no
   * size, and its vertices are left out by that. Nothing written if it does not fit.
   */
  bakeFar(out: FarBuffers, vertex: number, index: number, maxVerts: number, maxIndices: number): { verts: number; indices: number } {
    this.root.updateMatrixWorld(true);
    this.skeleton.update();
    const bm = this.skeleton.boneMatrices as Float32Array;
    const skin = bakeSkin({
      a: this.a, bm, data: this.data, extras: this.extras, wounds: this.book.count, caps: true,
      gone: b => Math.abs(bm[b * 16]!) + Math.abs(bm[b * 16 + 1]!) + Math.abs(bm[b * 16 + 2]!) < 1e-3,
    }, out, vertex, index, maxVerts, maxIndices);
    if (skin.indices === 0) return NOTHING;
    // All of what hangs on it, or it is not baked: a limb's slot is small, and a hand that lost its gun as it was baked
    // would be seen to.
    let needVerts = 0;
    let needIndices = 0;
    for (const clone of this.clones) {
      clone.traverse(o => {
        const mesh = o as THREE.Mesh;
        const g = mesh.isMesh && o.visible ? farGeometryFor(mesh) : null;
        const pos = g?.getAttribute('position');
        if (!g || !pos) return;
        needVerts += pos.count;
        needIndices += g.getIndex()?.count ?? pos.count;
      });
    }
    if (needVerts > maxVerts - skin.verts || needIndices > maxIndices - skin.indices) return NOTHING;
    const hung = bakeHung(this.clones, out, vertex + skin.verts, index + skin.indices, maxVerts - skin.verts, maxIndices - skin.indices, skin.burn);
    return { verts: skin.verts + hung.verts, indices: skin.indices + hung.indices };
  }

  /**
   * Hangs a torn end (gore/stumps/limbs.ts) on the limb's cut at `boneIndex`, the bone `pose` was given, in place of the
   * baked cap that closes it. It goes when the limb is given back, chars with the limb, and is baked with it.
   * `tuck`, in that bone's frame: where the skin that belonged to the body folds to, instead of the cut itself. Folded to
   * the cut it stands out of the limb as a cone, wide at a shoulder or a hip; folded to a point inside the limb it is a
   * hollow under the torn end.
   */
  mountEnd(boneIndex: number, prop: THREE.Object3D, tuck?: THREE.Vector3): void {
    const cap = this.a.model.capByBone.get(boneIndex);
    const capBone = cap ? this.allBones[cap.childCap]! : null;
    if (capBone) capBone.scale.setScalar(COLLAPSED);
    if (tuck) {
      const root = this.bones[boneIndex]!;
      // Every bone `pose` folded into the cut: those hung on the limb's first bone that are not its own chain's.
      const chain = this.a.children[boneIndex]!;
      for (let i = 0; i < this.allBones.length; i++) {
        const b = this.allBones[i]!;
        if (i !== boneIndex && b.parent === root && !chain.includes(i)) b.position.copy(tuck);
      }
    }
    if (this.kitCharred) charKit(prop, true);
    this.bones[boneIndex]!.add(prop);
    this.clones.push(prop);
    this.skeletonDirty = true;
  }

  /** Takes the pose of `src`'s chain from `boneIndex` down. */
  pose(src: Character, boneIndex: number): void {
    const a = this.a;
    const skel = a.model.meta.skeleton;
    const rigCount = this.bones.length;
    const chain = this.chain;
    chain.fill(0);
    const mark = (b: number) => {
      chain[b] = 1;
      for (const c of a.children[b]!) mark(c);
    };
    mark(boneIndex);

    // The chain root's parent may already be collapsed, and the bone itself may be too.
    src.root.updateMatrixWorld(true);
    const rootBone = this.bones[boneIndex]!;
    this.rootIndex = boneIndex;
    const parentIdx = this.a.rig.bones[boneIndex]!.parent;
    const srcBone = src.bones[boneIndex]!;
    if (parentIdx >= 0) {
      m.compose(srcBone.position, srcBone.quaternion, s.set(1, 1, 1)).premultiply(src.bones[parentIdx]!.matrixWorld);
    } else {
      m.copy(srcBone.matrixWorld);
    }
    this.root.add(rootBone);
    // A bone the body has a stand-in on (`Character.standIn`) keeps its skin folded away here too.
    // Copy the array so subsequent `src.standIn()` calls on the body cannot mutate this limb's inverses.
    this.skeleton.boneInverses = src.skeleton.boneInverses.slice();
    m.decompose(rootBone.position, rootBone.quaternion, s);
    rootBone.scale.setScalar(1);

    for (let i = 0; i < skel.length; i++) {
      if (i === boneIndex) continue;
      const b = this.allBones[i]!;
      const p = skel[i]!.parent;
      if (i < rigCount && chain[i]) {
        this.allBones[p]!.add(b);
        const sb = src.bones[i]!;
        b.position.copy(sb.position);
        b.quaternion.copy(sb.quaternion);
        b.scale.setScalar(src.isHidden(i) && !src.isHidden(p) ? COLLAPSED : 1);
      } else {
        // Everything else folds into the joint, which closes the skin around the child cap.
        rootBone.add(b);
        b.position.set(0, 0, 0);
        b.quaternion.identity();
        b.scale.setScalar(COLLAPSED);
      }
    }

    const cap = a.model.capByBone.get(boneIndex);
    if (cap) {
      const c = this.allBones[cap.childCap]!;
      rootBone.add(c);
      c.position.set(0, 0, 0);
      c.quaternion.identity();
      c.scale.setScalar(1);
    }
    const base = cap ? a.model.chains.get(boneIndex)! : a.model.lods[0]!;
    const gear = chain[H.head] && (src.organsGone & FACE_GEAR);
    const fit = gear && src.faceFit;
    this.mesh.geometry = fit ? brokenFaceGeometry(a.model, base, fit, gear) : base;

    src.copySurfaceTo(this.data, this.extras, this.book, this.worn, this.opens, chain);
    // The indexed chain samples only its own UV islands. Never retain
    // the donor's numeric layer or a mutable view into its pixels.
    if (Gore6.aging && DevFlags.bloodMap && a.bloodPool?.remembered(src)) {
      const print = a.bloodPool.paintOf(src, a.time.elapsed);
      if (print) a.bloodPool.showPaint(this, a.time.elapsed, true, print);
    }
    // A limb has nothing fading its flash, so a value copied mid-hit would stay lit for good.
    this.data[this.extras + EXTRA_PARAMS * 4 + 1] = 0;
    this.kitCharred = this.burn >= KIT_CHARS_AT;
    this.skeletonDirty = true;
    this.showWounds();
    if (Gore6.aging && this.inside) restoreEdges(this.inside, src.cutEdges(chain), true);
    for (const p of src.props) {
      // A prop that has already left the bone (a helmet shot off) stays where it went; one out of sight stays so.
      if (!chain[p.bone] || p.object.parent !== src.bones[p.bone] || !p.object.visible) continue;
      // A clone, because the limb can outlive the instance that shed it.
      const clone = cloneGear(p.object);
      clone.layers.set(0);
      clone.visible = true;
      if (this.kitCharred) charKit(clone, true);
      this.bones[p.bone]!.add(clone);
      this.clones.push(clone);
      p.object.visible = false;
    }
    this.root.position.set(0, 0, 0);
    this.root.quaternion.identity();
    this.root.visible = true;
    this.root.updateMatrixWorld(true);
  }

  release(): void {
    this.a.bloodPool?.release(this);
    for (const c of this.clones) c.removeFromParent();
    this.clones.length = 0;
    this.kitCharred = false;
    this.book.clear();
    this.worn.clear();
    this.opens.clear();
    this.skeleton.boneInverses = this.a.bindInverses;
    this.mesh.material = this.a.material;
    this.mesh.castShadow = true;
    if (this.inside) this.showInside(null);
    this.skeletonDirty = true;
    this.boneTextureUploaded = false;
    this.lastPoseSum = Number.NaN;
    this.installSkeletonUpdate();
    this.root.removeFromParent();
    this.epoch++;
    this.releaseHook?.(this);
  }
}
