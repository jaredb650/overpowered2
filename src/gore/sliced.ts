/**
 * The sword's signature. A slice replaces the character with two rigid meshes cut by the swing plane.
 * For a moment nothing moves, then the top slides off along the cut. That small delay is the whole effect.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type EmitterHandle, type HeldSliceTarget, type RayHit, type SliceFxKind, type SlicePlate, type TornPiece } from '../core/contracts';
import { supported } from './support';
import { cloneGear } from '../characters/plateStress';
import { groups } from '../physics/Physics';
import { rand } from '../core/math';
import type { BloodField } from './blood';
import type { ImpactEvents } from './impacts';
import { BodyGroup, cutInterior, cutMesh, weldTable, type AirwayLumen, type ArmpitInfo, type BoneCrossing, type CavityOptions, type CavityVolume, type CutResult, type CutSide, type SpineCrossSectionSpec, type SpineNode } from './cut';
import { planeSegments, ribbon } from './katana';
import { CCD_ON, Rag, RagTuning, SEED_STRIDE, type RagSource } from './rag';
import { rigInfo } from './rigInfo';
import { sear, searWith, type Sear } from './sear';
import { TrailTuning, type GibTrail, type Ribbon } from './trail';
import { burnTint, FireTuning, type BurningPiece } from './fire';
import { cookable } from './cooked';
import { cutBleedable, SLICE_META_TEXEL, tickCutBleed } from './cutBleed';
import { ARCHETYPES } from '../characters/archetypes';
import { placedPieces, shareAcrossMeshes } from '../render/drawList';
import { DevFlags } from '../core/devflags';
import { HumanoidBone, type GoreRegion, type RigDef } from '../characters/rig';
import { Organ } from '../characters/anatomy/build';
import { BONE_TEXTURE_SIZE, EXTRA_BLOOD_MAP, EXTRA_PARAMS } from '../characters/anatomy/glsl';
import type { OrganKind } from './organs';
import { flareCut, lineCavity, PeelTuning, ribCrossings } from './peel';
import { deformLimb, PeelBuild, peelFrame, revealedOrgans, type LimbRest, type PeelFrame, type PeelInsides } from './peelBuild';
import type { BloodSurfacePool } from '../characters/anatomy/bloodSurface';
import { buildSliceWalkMesh, SliceSeamBleed, type SliceBloodGroup, type SliceWalkMesh } from './sliceSeamBleed';
import { SliceStrands } from './sliceStrands';
import { CleaveBuild, CleaveHold, cleavedPlates, CleaveTuning, disposeSplits, splitGeometry, type CleaveDeps, type CleaveFrame, type PlateSplits } from './cleave';
import { planArteries, type SliceArtery } from './sliceArtery';
import type { SpurtField } from './spurt';
import { isBladeExecution, isClaymoreSource, isInstantChopSlice, isKatanaSource } from '../audio/severSound';

const HB = HumanoidBone;

const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

/** `?sliceinsides=0` disables open-cavity real internals and reverts to flat caps, for before/after diffs. */
const SLICE_INSIDES_DEFAULT = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('sliceinsides') === '0');
/** `?slicerag=0` disables multi-bone Rag handoff on sliced halves (reverts to rigid-block halves). */
const SLICE_RAG_DEFAULT = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('slicerag') === '0');

export type SliceRegion = 'waist' | 'chest' | 'diagonal' | 'head' | 'neck' | 'limb' | 'none';
export type InteriorLod = 'full' | 'far' | 'flat';

export interface SliceSpillPlan {
  region: SliceRegion;
  organs: OrganKind[];
  /** Bitmask of `1 << Organ.*` to strip from `bakeInteriorPose` so spilled organs never duplicate inside. */
  skipOrgans: number;
  /** Strip brain from `bakeInteriorPose` when brain halves spill out. */
  skipBrain: boolean;
  /** Hanging gut ropes attached to the open cavity halves. */
  hangRopes: number;
  /** Loose gut strands spilled out of the gap. */
  spillRopes: number;
  /** `'brain'` chunks tumbling out of an open cranium. */
  brains: number;
  /** Small `'meat'` scraps tumbling out of an open cranium. */
  meatScraps: number;
}

export interface SliceSpillEvent {
  injuries?: CharacterInstance['organInjuries'];
  plan: SliceSpillPlan;
  upper: Half;
  lower: Half;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  slide: THREE.Vector3;
  /** Character anatomical +X (left) and +Z (forward) axes in world space at cut time. */
  charRight: THREE.Vector3;
  charForward: THREE.Vector3;
  scale: number;
  headRadius: number;
  burn: number;
  seed: number;
}

interface PendingSpill {
  fired: boolean;
  event: SliceSpillEvent;
}

interface SliceRigSnapshot {
  rig: RigDef;
  severed: Set<GoreRegion>;
  bonesLocalPos: THREE.Vector3[];
  bonesLocalQuat: THREE.Quaternion[];
  bonesWorld: THREE.Matrix4[];
  bonesPos: THREE.Vector3[];
  parentRootWorld: THREE.Matrix4;
  hipsY: number;
  scale: number;
}

function swordCut(damage: DamageInfo): boolean {
  return !damage.vaporize && (isKatanaSource(damage.source) || isClaymoreSource(damage.source) || isBladeExecution(damage.source));
}

interface HeldCutRecord {
  point: THREE.Vector3;
  normal: THREE.Vector3;
  dir: THREE.Vector3;
  slide: THREE.Vector3;
  segments: number[];
  seamMesh: THREE.Mesh | null;
  region: SliceRegion;
  /** A line drawn and sprayed but not cut (`sliceOpts.spray.lines`): no piece parts along it. */
  lineOnly?: boolean;
}

interface HeldSpillEntry {
  plan: SliceSpillPlan;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  slide: THREE.Vector3;
  seed: number;
}

type SpillBucket = 'abdomen' | 'chest' | 'head';

class HeldSlice {
  readonly cuts: HeldCutRecord[] = [];
  readonly halves: Half[] = [];
  readonly spilledRegions = new Set<SpillBucket>();
  readonly spills: HeldSpillEntry[] = [];
  organsGone: number;
  releaseAt: number;
  sprayAt: number;
  sprayFired = false;
  /** Seconds between one line's spray and the next (`sliceOpts.spray.step`); 0: every line at once. */
  sprayStep = 0;
  /** Lines sprayed so far, in `cuts` order. */
  sprayed = 0;
  /** A katana execution's: no slash may add a cut to it or lengthen its hold. */
  closed = false;
  /**
   * Pieces given a spurting stump as they part, the biggest first (a katana execution's: the camera is a metre off, and ten
   * stumps at once hide the pieces sliding apart); every piece when unset.
   */
  stumps = Infinity;
  arteries = false;
  postSprayAt = 0;
  postSprayFired = false;
  released = false;
  /** Externally held until `releaseHeld(handle)` is called (Knee Flurry). Ignores world-time spray/release timers. */
  externalHold = false;
  /** Maximum stacked cut planes for this held body (defaults to `SliceTuning.maxStackedCuts`; raised for Knee Flurry). */
  maxCuts = SliceTuning.maxStackedCuts;
  /** Flight velocity carried from the flying knee, added to every piece on release. */
  carryVelocity: THREE.Vector3 | null = null;
  /** Min/max outward push speed (m/s) along cuts added on top of `carryVelocity` at release. */
  pushRange: readonly [number, number] | null = null;
  /** Min/max random tumble angular speed (rad/s) applied to each piece on release. */
  tumbleRange: readonly [number, number] | null = null;
  /** Min/max extra upward pop speed (m/s) applied to each piece on release. */
  popRange: readonly [number, number] | null = null;
  /** World-time duration (s) each released piece trails blood through the air. */
  trailSeconds = 0;
  bleedGroup: SliceBloodGroup | null = null;
  constructor(
    readonly id: number,
    readonly born: number,
    readonly center: THREE.Vector3,
    readonly radius: number,
    readonly scale: number,
    public skin: THREE.Material,
    readonly burn: number,
    readonly machine: boolean,
    readonly vaporize: boolean,
    readonly fxKind: SliceFxKind,
    readonly snap: SliceRigSnapshot,
    readonly totalBoneWeight: Float32Array | null,
    readonly cavityInfo: { cavity: CavityOptions; headCenter?: THREE.Vector3; headRadius?: number } | null,
    readonly headRadius: number,
    readonly charRight: THREE.Vector3,
    readonly charForward: THREE.Vector3,
    readonly wantRag: boolean,
    readonly baseSeed: number,
    organsGone: number,
    releaseAt: number,
    sprayAt: number,
    readonly injuries?: CharacterInstance['organInjuries'],
  ) {
    this.organsGone = organsGone;
    this.releaseAt = releaseAt;
    this.sprayAt = sprayAt;
  }
}

interface RagSlicePrep {
  rig: RigDef;
  chainRoot: number;
  anchorBone: number;
  mask: Uint8Array;
  bodyCount: number;
  localPos: THREE.Vector3[];
  localQuat: THREE.Quaternion[];
  parentRootWorld: THREE.Matrix4;
  boneInverses: THREE.Matrix4[];
  skin: THREE.Material;
  buckleLegs: boolean;
  isUpper: boolean;
  scale: number;
  seed: number;
  /** Every bone's own speed and spin, in place of one body's (`adoptTorn`). */
  motion?: Float32Array;
}

export const SliceTuning = {
  /**
   * Halves and broken trunk pieces kept (torso.ts). Past this the oldest sinks, but only once it has lain `minShown`
   * seconds: a crowd blown up in one go keeps every piece in sight a while. Past `hardCap` the oldest go whatever.
   */
  maxHalves: 28,
  minShown: 8,
  hardCap: 44,
  /** Seconds an idle single-slash kill hangs together before sliding apart (Beat 1 -> Beat 2 -> Beat 3). */
  holdSeconds: 0.22,
  /** Seconds before `releaseAt` when Beat 2 pressurized arterial blood spray + `katana_slice_spray` hiss fires (idle single kill). */
  sprayLeadSeconds: 0.11,
  /** Seconds before `releaseAt` when Beat 2 pressurized spray erupts on a multi-slash release (>= 2 cuts). */
  multiSprayLeadSeconds: 0.14,
  /** Active combo grace hold window (s) when player is swinging/queuing katana within melee reach of a freshly killed body. */
  comboHoldSeconds: 0.42,
  /** Remaining grace window reset (s) granted on each accepted follow-up katana slash (clamped by `maxHoldSeconds`). */
  followupGraceSeconds: 0.38,
  /** Maximum total stacked cut planes per held body (1 killing cut + up to 3 follow-up cuts). */
  maxStackedCuts: 4,
  /** Hard ceiling (s) from killing blow so held bodies never freeze indefinitely. */
  maxHoldSeconds: 1.5,
  /** Brief follow-through spray pulse window (s) as separated gaps crack open. */
  postReleaseSpraySeconds: 0.08,
  /** Degenerate plane guard: reject follow-up plane if |dot(n1, n2)| >= minPlaneCos (~12 deg) AND offset < minPlaneOffset * scale. */
  minPlaneCos: 0.978,
  minPlaneOffset: 0.045,
  /** Seconds a multi-bone half glides cleanly along the cut plane before handing off to live `Rag` ragdoll physics. */
  slideSeconds: 0.16,
  /** Speed along the cut once it lets go, m/s. */
  slideSpeed: 1.9,
  /** Speed apart across the cut, m/s. */
  partSpeed: 0.55,
  /** Share of gravity during the hold. */
  holdGravity: 0.12,
  calmSpeed: 0.3,
  calmSpin: 0.65,
  settle: 0.5,
  ragSettle: 0.85,
  maxSimTime: 7,
  maxRagSimTime: 10,
  sinkSeconds: 2.2,
  density: 900,
  /** Enable open-cavity real internals + delayed organ/gut/brain spill (`?sliceinsides=0` disables). */
  insides: SLICE_INSIDES_DEFAULT,
  /** Enable multi-bone `Rag` ragdoll handoff on sliced pieces (`?slicerag=0` disables). */
  ragdoll: SLICE_RAG_DEFAULT,
  /** Maximum simultaneous active ragdolled sliced halves; excess cuts fall back to rigid halves. */
  maxRagHalves: 12,
  /** Cavity open-loop thresholds and collar/bevel dimensions. */
  cavity: {
    trunkArea: 0.012,
    headArea: 0.0065,
    rimWidth: 0.012,
    bevelInset: 0.008,
    bevelDepth: 0.012,
  },
  /** LOD and per-frame / active-count budgets for real interior clipping. */
  lod: {
    nearDist: 14,
    farDist: 26,
    maxFullPerFrame: 2,
    maxFarPerFrame: 4,
    maxFullActive: 12,
    maxFarActive: 16,
  },
  /**
   * A vaporizing cut's halves (the energy blade, DamageInfo.vaporize): they fall apart as any halves do, then once `lift` of
   * their time has gone they float up as the Lance's vaporized bodies do (VaporTuning's lift and drag), and are ash at the end
   * of `seconds`: long enough that the cut reads first. An ember and a spark every `ashEvery`.
   */
  vapor: { seconds: [1.1, 1.4] as const, lift: 0.3, gravity: -0.03, drag: 1.3, rise: 0.6, ashEvery: 0.09 },
};

/**
 * A katana execution's slice (`DamageInfo.sliceOpts`, gore/katana.ts). Never part of a plain slice: a cut with no options
 * runs the code above it as it always has.
 */
export const KatanaSlice = {
  /** Planes past the kill's own. */
  maxMore: 3,
  /** Pieces a many-plane cut leaves at most; the halves cap counts them as any halves. */
  maxPieces: 10,
  /** A piece less than this across (its longest side) is not kept: it goes as a spit of blood. */
  minAcross: 0.06,
  /** The longest the pieces may hang together, seconds. */
  holdMax: 0.6,
  /** A many-plane cut's pieces let go one after another over this many seconds, the highest first. */
  letGo: 0.12,
  /** Each piece of a many-plane cut is pushed out from the middle of his trunk at this many m/s. */
  push: [0.4, 0.9] as const,
  /** No piece leaves faster than this, m/s. */
  maxSpeed: 2.5,
  /** A precut is thrown away and the slice cut afresh if any bone has moved further than this since, metres. */
  poseSlack: 0.02,
  /** A plane given to the slice is the precut's own when the normals agree to this cosine (about 2 degrees)... */
  planeCos: 0.9994,
  /** ...and the planes lie within this many metres of each other. */
  planeOffset: 0.01,
  /** Precuts kept at once; the oldest goes. */
  maxJobs: 2,
  /** A precut nobody sliced is dropped after this many seconds. */
  jobSeconds: 6,
};

/** A plane in the world: a point on it and its unit normal. */
export interface CutPlane { readonly point: THREE.Vector3; readonly normal: THREE.Vector3 }

/**
 * Seconds hung together, m/s apart across the cut, m/s along it. `pin`: held kinematic until its own release whatever the
 * hold (a many-plane cut's pieces, whose releases are staggered past the hold). `seam: false`: an energy-cut piece burns
 * with no glowing seam (a peel's base, whose cut is the hidden waist).
 */
interface Parting { hold: number; part: number; slide: number; pin?: boolean; seam?: boolean; instant?: boolean }

/** A pooled body's life: counts up each time it is given back (`Character.epoch`). 0 for a body without one. */
export function epochOf(char: CharacterInstance): number {
  return (char as { epoch?: number }).epoch ?? 0;
}

/**
 * A cut worked out a plane at a time: from the body baked as it stood, the first plane cuts the whole of it, each next one
 * every piece the ones before made. `SliceField.precut` steps one a frame; a slice finishes whatever is left at once.
 */
class CutJob {
  /** The first plane's own result, for a one-plane cut's upper and lower halves. */
  first: CutResult | null = null;
  /** Every piece so far, origins in the world. */
  pieces: CutSide[] = [];
  done = 0;
  failed = false;
  born = 0;
  /** Its first plane carries his ribs as bone discs (`sliceOpts.reveal`): only a revealed kill may take it, and only it. */
  ribs = false;
  /**
   * A one-plane cut with his real insides (as a plain slice has them): the plan of what spills when the halves part, the
   * open-cavity options, and once cut, the insides of each half (`cutInterior`). Null: flat faces as before.
   */
  insides: { plan: SliceSpillPlan; skipOrgans: number; skipBrain: boolean; cavity: ReturnType<typeof buildCavityOptions> } | null = null;
  intAbove: (THREE.BufferGeometry | null)[] | null = null;
  intBelow: (THREE.BufferGeometry | null)[] | null = null;
  /**
   * A cut with his insides is two steps on the first plane: his body (`cutMesh`), then his insides baked and cut to match
   * (`cutInterior`), so a precut spreads them over two frames. The body's cut waits here between them.
   */
  outer: CutResult | null = null;
  /**
   * A many-plane cut with his insides (`sliceOpts.spray`): each piece's insides, in step with `pieces`, what spills from
   * which plane when they part, and each plane's line on his skin as he stood (for its seam and spray).
   */
  ints: (THREE.BufferGeometry | null)[] | null = null;
  spills: { plan: SliceSpillPlan; plane: number }[] = [];
  segments: number[][] | null = null;
  /** Unattached ribbons, one built per spare frame. The held slice takes ownership at impact. */
  ribbons: (THREE.BufferGeometry | null)[] | null = null;
  /** Final pieces only. No live blood layers or emitters until the cut is actually taken. */
  surfaces: Map<CutSide, SliceWalkMesh | null> | null = null;
  constructor(
    readonly char: CharacterInstance,
    readonly planes: CutPlane[],
    public geometry: THREE.BufferGeometry | null,
    readonly weld: Int32Array | null,
    /** The bones crossing each plane, in the world, as he stood. */
    readonly crossings: BoneCrossing[][],
    /** Every bone's world matrix as he stood, to tell whether his skin has moved since (`poseMoved`). */
    readonly pose: Float32Array,
    readonly machine: boolean,
    /** Which life of a pooled body this is for: a body given back and spawned again is another man. */
    readonly epoch: number,
  ) {}

  get finished(): boolean {
    return this.failed || this.done >= this.planes.length;
  }

  dispose(): void {
    for (const ribbon of this.ribbons ?? []) ribbon?.dispose();
    this.ribbons = null;
    this.geometry?.dispose();
    this.geometry = null;
    for (const p of this.pieces) p.geometry.dispose();
    this.pieces = [];
    this.first = null;
    for (const s of [...(this.outer?.above ?? []), ...(this.outer?.below ?? [])]) s.geometry.dispose();
    this.outer = null;
    for (const g of this.intAbove ?? []) g?.dispose();
    for (const g of this.intBelow ?? []) g?.dispose();
    this.intAbove = this.intBelow = null;
    for (const g of this.ints ?? []) g?.dispose();
    this.ints = null;
  }
}

const _up = new THREE.Vector3(0, 1, 0);
const _tint = new THREE.Color();
const IDENTITY = new THREE.Matrix4();
/**
 * The hub's weight as a share of the base's own (`weldHub`): enough that the tops' hinges hold to it (at a thousandth they
 * stretched 40 cm in a second; at a quarter 5 cm through his fall; at a half under 5 cm), lighter than his legs.
 */
const HUB_WEIGHT = 0.5;
const _hubQ = new THREE.Quaternion();
const _hubQ2 = new THREE.Quaternion();
const _hubV = new THREE.Vector3();

/** A half or a trunk piece. It can burn (`BurningPiece`: gore/fire.ts), drawn charred by its instance colour. */
export class Half implements BurningPiece {
  /** Ordinary wet separation only. Held and execution cuts own their timing. */
  pullsFilm = false;
  body: RAPIER.RigidBody | null = null;
  emitter: EmitterHandle | null = null;
  artery: SliceArtery | null = null;
  /** Real clipped internal anatomy child mesh (skeleton, organs, bowel, skull/jaw/teeth) when open-cavity slicing ran. */
  interior: THREE.InstancedMesh | null = null;
  /** Shared delayed spill trigger fired once when `releaseAt` elapses. */
  spill: PendingSpill | null = null;
  /** Precomputed cut-time bone pose/inverses awaiting Phase 3 `Rag` handoff after the crisp planar slide. */
  ragPrep: RagSlicePrep | null = null;
  /** World time at which this rigid half hands off to live multi-bone `Rag` physics (0 if not scheduled). */
  ragAt = 0;
  /** Live multi-bone ragdoll chain once Phase 3 handoff has occurred. */
  rag: Rag | null = null;
  /**
   * A peel's base once it is a ragdoll: its old rigid body, kept as the hub the tops' hinges hold to, light and touching
   * nothing, welded to the ragdoll's pelvis (`weldHub`), so his legs and the opened tops fall as one body.
   */
  hub: RAPIER.RigidBody | null = null;
  /** Unskinned insides moved onto the ragdoll's hips bone at handoff (`handoffToRag`); disposed with the piece. */
  hipsInterior: THREE.InstancedMesh | null = null;
  /** Scene root group holding the ragdolled `SkinnedMesh`es and cloned bone hierarchy. */
  ragRoot: THREE.Group | null = null;
  /** Cloned skeleton shared by `skinMesh` and `interiorSkin`. */
  skeleton: THREE.Skeleton | null = null;
  /** Cloned rig bones driven by `rag`. */
  ragBones: THREE.Bone[] | null = null;
  /** Outer skinned mesh once handed off to `rag`. */
  skinMesh: THREE.SkinnedMesh | null = null;
  /** Interior anatomy skinned mesh sharing `skeleton` once handed off to `rag`. */
  interiorSkin: THREE.SkinnedMesh | null = null;
  /** Primary bone near the cut opening used to anchor hanging gut ropes and stump blood spray. */
  anchorBone = 0;
  /** Live world-space anchor & bounds for FireSystem once handed off to `rag`. */
  fireProxy: THREE.Object3D | null = null;
  readonly ragMin = new THREE.Vector3();
  readonly ragMax = new THREE.Vector3();
  calm = 0;
  age = 0;
  releaseAt = 0;
  /** World time the cut opened (1e9 while held), driving delayed cut-face bleed-in and outside edge streaks. */
  splitAt = 1e9;
  /** 1-based `tBloodMap` layer shared by this slice's halves (0 = clean). */
  bloodLayer = 0;
  /** True for organic blade-sliced halves wearing `cutCap()` (false for exploded gibs, machines, energy blade). */
  cutFace = false;
  sinking = -1;
  pooled = false;
  /** True for organic pieces released by a Knee Flurry so their first floor hit leaves a splash + growing pool. */
  flurryPiece = false;
  flurryLanded = false;
  /** Previous frame's vertical velocity (m/s) for Knee Flurry flat-ground rebound damping. */
  flurryPrevVy = 0;
  born = 0;
  /** A trunk piece's geometry belongs to its archetype's kit, so it is never disposed with the piece. */
  shared = false;
  speed = 0;
  /** World time this half may next be heard landing. */
  nextThud = 0;
  /** A thrown trunk piece or Knee Flurry chunk: the ribbon of blood it trails while it flies (trail.ts). */
  ribbon: Ribbon | null = null;
  /** World time until which `ribbon` keeps feeding (0 = default `born + TrailTuning.seconds`). */
  trailUntil = 0;
  /** Burning away (a vaporizing cut): when it started, how long it takes, its materials, whether it has lifted, the next spark. */
  vapor = -1;
  vaporFor = 0;
  sear: Sear | null = null;
  lifted = false;
  ashAt = 0;
  readonly slide = new THREE.Vector3();
  readonly p = new THREE.Vector3();
  readonly q = new THREE.Quaternion();
  readonly v = new THREE.Vector3();
  readonly w = new THREE.Vector3();
  /** 0..1 char: the body's when it was cut, and on from there if it is burning. */
  burn = 0;
  /** A piece of a machine's hull: it sparks, and has no blood in it. */
  scrap = false;
  /** Whether Rapier CCD is currently enabled on `body` (turned off once speed slows below 4 m/s). */
  ccd = false;
  /** Held kinematic through a katana slice's long hold (`KatanaSlice`): it turns dynamic as it lets go. */
  still = false;
  /** A katana peel's hinge this piece is in (`SliceField.cutPeel`): the base, or one of the two tops. */
  peel: PeelHinge | null = null;
  /** Its turn as it lets go, rad/s: a peel's top folding out. Zero for every other piece (none is set). */
  readonly spin = new THREE.Vector3();
  /** A peel's top: the point it turns about (world, as cut), and its loose arms. */
  readonly pivot = new THREE.Vector3();
  limbs: Limb[] | null = null;
  /** Uncrossed armour plates / worn helmets riding this piece (cloned before `char.release()`). */
  plates: AttachedPlate[] | null = null;
  /** Crossed armour plates / worn helmets held seated until `releaseAt`, then burst at parting. */
  plateBursts: PendingPlateBurst[] | null = null;
  /** Shared group id for sibling pieces spawned from the same slice/cleave, used for cross-half contact suppression. */
  sliceGroup = 0;
  /** Seconds to suppress rigid sibling contacts upon release (extended by CleaveHold across its rigid tipping phase). */
  suppressRigidFor = 0.18;
  /** Stake pins attached to this half so waking a frozen pinned half restores its joints. */
  readonly pins: { local: THREE.Vector3; anchor: THREE.Vector3; bone?: number }[] = [];
  constructor(readonly mesh: THREE.Mesh, readonly side: CutSide) {}

  get root(): THREE.Object3D {
    return this.fireProxy ?? this.ragRoot ?? this.mesh;
  }
  get min(): THREE.Vector3 {
    return this.fireProxy ? this.ragMin : this.side.min;
  }
  get max(): THREE.Vector3 {
    return this.fireProxy ? this.ragMax : this.side.max;
  }
  /** Burnt past the soot line: it has no blood left to spray, trail or pool. */
  get dry(): boolean {
    return this.burn >= FireTuning.sootFrom;
  }

  /** Pushes burn, split time, and 1-based blood-map layer to the rigid instance colour or ragdoll bone texture. */
  syncTint(): void {
    if (this.skeleton && this.ragBones) {
      const data = this.skeleton.boneMatrices;
      if (data) {
        const extras = this.ragBones.length * 4;
        const bm = (extras + EXTRA_BLOOD_MAP) * 4;
        const bp = (extras + EXTRA_PARAMS) * 4;
        const meta = SLICE_META_TEXEL * 4;
        data[bm] = this.bloodLayer;
        data[bp + 2] = this.burn;
        data[meta] = this.splitAt;
        data[meta + 1] = this.cutFace ? 1 : 0;
        data[meta + 2] = this.burn;
        data[meta + 3] = 0;
        if (this.skeleton.boneTexture) this.skeleton.boneTexture.needsUpdate = true;
      }
      return;
    }
    const mesh = this.mesh as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    burnTint(_tint, this.burn, 0, this.cutFace ? this.splitAt : this.born, this.bloodLayer + (this.cutFace ? 0.25 : 0));
    mesh.setColorAt(0, _tint);
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Records the exact world time this cut opened (`t = 0`) and syncs it to the shader. */
  markSplit(at: number): void {
    this.splitAt = at;
    this.syncTint();
  }

  /** Assigns (or clears with 0) the 1-based `tBloodMap` layer rendered on this piece's outer skin. */
  setBloodLayer(layer: number): void {
    if (this.bloodLayer === layer) return;
    this.bloodLayer = layer;
    this.syncTint();
  }

  /** Only a piece made to burn (`SliceField.meshFor`) has a colour to write it in. Safe on ragdolled `SkinnedMesh`es. */
  setBurn(amount: number): void {
    this.burn = amount;
    this.syncTint();
    if (this.ragRoot) return;
    if (this.interior && this.interior.isInstancedMesh) {
      burnTint(_tint, amount, 0, this.born);
      this.interior.setColorAt(0, _tint);
      if (this.interior.instanceColor) this.interior.instanceColor.needsUpdate = true;
    }
  }
}

/**
 * A katana peel (`sliceOpts.hinge`): the base (his hips and legs) and the two tops cut apart down to it, each top held to
 * the base by one revolute joint at its own outer edge of his waist, so they fold out from the cut like a book opening.
 */
export class PeelHinge {
  readonly joints: RAPIER.ImpulseJoint[] = [];
  /** Where each top's joint is, in the base's frame and in the top's (the same point when it was cut), for checks. */
  readonly onBase: THREE.Vector3[] = [];
  readonly onTop: THREE.Vector3[] = [];
  /** The axis each top turns out about (world, as cut), and his waist's centre at the cut and its up, for checks. */
  readonly axes: THREE.Vector3[] = [];
  readonly centre = new THREE.Vector3();
  readonly up = new THREE.Vector3();
  /** Level, square to the cut, towards the first top. */
  readonly out = new THREE.Vector3();
  constructor(readonly base: Half, readonly tops: Half[]) {}
}

/** A loose arm on a peel's top: its two bodies, its shoulder and elbow joints, where the bodies were made. */
export class Limb {
  constructor(
    readonly rest: LimbRest,
    readonly upper: RAPIER.RigidBody,
    readonly fore: RAPIER.RigidBody,
    readonly joints: RAPIER.ImpulseJoint[],
    readonly cu: THREE.Vector3,
    readonly cf: THREE.Vector3,
  ) {}
}

/** An uncrossed plate/helmet cloned onto a `Half` (tracks peel limp arms and ragdoll bone handoff). */
interface PlateLimbBind {
  readonly body: RAPIER.RigidBody;
  readonly localPos: THREE.Vector3;
  readonly localQuat: THREE.Quaternion;
  readonly localScale: THREE.Vector3;
}
interface AttachedPlate {
  readonly mesh: THREE.Mesh;
  readonly bone: number;
  readonly searMats: THREE.Material[] | null;
  limbBind: PlateLimbBind | null;
  /** Its geometry was made for it (a plate a cleave split): disposed with it. */
  ownGeometry?: boolean;
}
interface PendingPlateBurst {
  readonly mesh: THREE.Mesh;
  readonly fire?: (clone: THREE.Mesh) => void;
}

const _topPose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };
const _upperPose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };
const _forePose = { t: new THREE.Vector3(), q: new THREE.Quaternion() };

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Quaternion();
const _vec = { x: 0, y: 0, z: 0 };
const _lv = { x: 0, y: 0, z: 0 };
const HALF_CCD_SPEED = 4.0;
const HALF_CCD_SPEED_SQ = HALF_CCD_SPEED * HALF_CCD_SPEED;
/** Max upward rebound speed (m/s) for Knee Flurry pieces off flat concrete so they skid & tumble low (<= 1.5 m). */
const FLURRY_MAX_BOUNCE_VY = 2.2;
const _flurryDown = new THREE.Vector3(0, -1, 0);
const _flurryHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const _bHips = new THREE.Vector3();
const _bSpine = new THREE.Vector3();
const _bChest = new THREE.Vector3();
const _bNeck = new THREE.Vector3();
const _bHead = new THREE.Vector3();
const _bHeadUp = new THREE.Vector3();
const _bJaw = new THREE.Vector3();
const _bCrown = new THREE.Vector3();
const _bPelvisBot = new THREE.Vector3();
const _bSpineMid = new THREE.Vector3();
const _bChestBot = new THREE.Vector3();
const _bChestTop = new THREE.Vector3();
const _bHeadCenter = new THREE.Vector3();
const _bTmp = new THREE.Vector3();
const _bTmp2 = new THREE.Vector3();

function distSqPointToSegment(
  px: number, py: number, pz: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
): number {
  const abx = bx - ax, aby = by - ay, abz = bz - az;
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const abLenSq = abx * abx + aby * aby + abz * abz;
  let t = abLenSq > 1e-8 ? (apx * abx + apy * aby + apz * abz) / abLenSq : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = apx - abx * t;
  const dy = apy - aby * t;
  const dz = apz - abz * t;
  return dx * dx + dy * dy + dz * dz;
}

/** True if the plane `(point, normal)` crosses the cylinder of radius `r` around segment `[a, b]`. */
function planeHitsCylinder(
  point: THREE.Vector3, normal: THREE.Vector3,
  a: THREE.Vector3, b: THREE.Vector3, radius: number,
): boolean {
  const da = (a.x - point.x) * normal.x + (a.y - point.y) * normal.y + (a.z - point.z) * normal.z;
  const db = (b.x - point.x) * normal.x + (b.y - point.y) * normal.y + (b.z - point.z) * normal.z;
  const ax = b.x - a.x, ay = b.y - a.y, az = b.z - a.z;
  const len = Math.hypot(ax, ay, az);
  let spread = 0;
  if (radius > 0 && len > 1e-5) {
    const dot = (ax * normal.x + ay * normal.y + az * normal.z) / len;
    spread = radius * Math.sqrt(Math.max(0, 1 - dot * dot));
  }
  const lo = Math.min(da, db) - spread;
  const hi = Math.max(da, db) + spread;
  return lo <= 0 && hi >= 0;
}

/**
 * Classifies which anatomical region of a humanoid character a slice plane crosses, using posed world bone positions.
 * Returns `'none'` for non-humanoid rigs.
 */
export function classifySliceRegion(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3): SliceRegion {
  if (char.rig.bones.length <= HB.handR || char.rig.bones[HB.head]?.name !== 'head') return 'none';
  const scale = char.rig.height / 1.85;
  const nLen = normal.length();
  const n = nLen > 1e-6 ? _bTmp.copy(normal).divideScalar(nLen) : _bTmp.set(0, 1, 0);

  _bHips.setFromMatrixPosition(char.bones[HB.hips]!.matrixWorld);
  _bSpine.setFromMatrixPosition(char.bones[HB.spine]!.matrixWorld);
  _bChest.setFromMatrixPosition(char.bones[HB.chest]!.matrixWorld);
  _bNeck.setFromMatrixPosition(char.bones[HB.neck]!.matrixWorld);
  _bHead.setFromMatrixPosition(char.bones[HB.head]!.matrixWorld);

  // Head's local +Y axis in world space (falls back to neck -> head).
  const hm = char.bones[HB.head]!.matrixWorld.elements;
  _bHeadUp.set(hm[4]!, hm[5]!, hm[6]!);
  if (_bHeadUp.lengthSq() < 1e-6) _bHeadUp.copy(_bHead).sub(_bNeck);
  _bHeadUp.normalize();

  const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
  _bJaw.copy(_bHead).addScaledVector(_bHeadUp, 0.01 * scale);
  _bCrown.copy(_bHead).addScaledVector(_bHeadUp, headRadius * 1.95);
  _bHeadCenter.copy(_bHead).addScaledVector(_bHeadUp, headRadius * 0.9);

  // Spine axis for pelvis bottom and torso band boundaries.
  _bTmp2.copy(_bSpine).sub(_bHips);
  if (_bTmp2.lengthSq() < 1e-6) _bTmp2.set(0, 1, 0);
  else _bTmp2.normalize();
  _bPelvisBot.copy(_bHips).addScaledVector(_bTmp2, -0.09 * scale);
  _bSpineMid.copy(_bSpine).lerp(_bChest, 0.32);
  _bChestBot.copy(_bSpine).lerp(_bChest, 0.48);
  _bChestTop.copy(_bChest).lerp(_bNeck, 0.45);

  const trunkR = 0.13 * scale;
  const bellyHit = !char.severed.has('abdomen') && planeHitsCylinder(point, n, _bPelvisBot, _bSpineMid, trunkR);
  const chestHit = !char.severed.has('chest') && planeHitsCylinder(point, n, _bChestBot, _bChestTop, trunkR);
  const headHit = !char.severed.has('head') && planeHitsCylinder(point, n, _bJaw, _bCrown, headRadius * 0.65);
  const neckHit = !char.severed.has('head') && planeHitsCylinder(point, n, _bChestTop, _bJaw, 0.05 * scale);

  if (bellyHit && chestHit) return 'diagonal';
  if (bellyHit) return 'waist';
  if (chestHit) return 'chest';
  if (headHit) return 'head';
  if (neckHit) return 'neck';

  // Check if any unsevered limb bone segment crosses the plane.
  const info = rigInfo(char.rig);
  for (let i = HB.upperArmL; i < info.count; i++) {
    const def = char.rig.bones[i]!;
    if (char.severed.has(def.region)) continue;
    const p = def.parent;
    if (p < 0) continue;
    _bTmp2.setFromMatrixPosition(char.bones[p]!.matrixWorld);
    _bHeadCenter.setFromMatrixPosition(char.bones[i]!.matrixWorld);
    if (planeHitsCylinder(point, n, _bTmp2, _bHeadCenter, (def.hit?.radius ?? 0.05 * scale) * 0.8)) {
      return 'limb';
    }
  }
  return 'none';
}

/**
 * Computes what organs, gut ropes, and brain halves spill for a slice in `region`, skipping already-taken organs
 * (`organsGone` bitmask) and skipping all wet spill on machines, vaporized cuts, or charred bodies.
 */
export function planSliceSpill(
  region: SliceRegion,
  organsGone: number,
  opts?: { machine?: boolean; vaporize?: boolean; burn?: number },
): SliceSpillPlan {
  const plan: SliceSpillPlan = {
    region,
    organs: [],
    skipOrgans: 0,
    skipBrain: false,
    hangRopes: 0,
    spillRopes: 0,
    brains: 0,
    meatScraps: 0,
  };
  if (opts?.machine || opts?.vaporize || (opts?.burn ?? 0) >= FireTuning.sootFrom) return plan;

  const take = (id: number, kind: OrganKind): void => {
    const bit = 1 << id;
    if ((organsGone & bit) !== 0 || (plan.skipOrgans & bit) !== 0) return;
    plan.skipOrgans |= bit;
    plan.organs.push(kind);
  };

  switch (region) {
    case 'waist':
      plan.hangRopes = 3;
      plan.spillRopes = 2;
      take(Organ.stomach, 'stomach');
      take(Organ.liver, 'liver');
      break;
    case 'chest':
      take(Organ.heart, 'heart');
      if ((organsGone & (1 << Organ.lungL)) === 0) take(Organ.lungL, 'lung');
      else take(Organ.lungR, 'lung');
      break;
    case 'diagonal': {
      plan.hangRopes = 2;
      plan.spillRopes = 1;
      const order: readonly [number, OrganKind][] = [
        [Organ.lungL, 'lung'],
        [Organ.liver, 'liver'],
        [Organ.stomach, 'stomach'],
        [Organ.heart, 'heart'],
        [Organ.lungR, 'lung'],
      ];
      for (const [id, kind] of order) {
        if (plan.organs.length >= 3) break;
        take(id, kind);
      }
      break;
    }
    case 'head':
      if ((organsGone & (1 << Organ.brain)) === 0) {
        plan.brains = 2;
        plan.skipBrain = true;
        plan.meatScraps = 2;
      }
      break;
    default:
      break;
  }
  return plan;
}

/** Extracts an orthonormal right/up/forward basis from a bone's world matrix with safe directional fallbacks. */
function boneAxes(bone: THREE.Object3D, upFallback: THREE.Vector3): { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 } {
  const m = bone.matrixWorld.elements;
  const y = new THREE.Vector3(m[4]!, m[5]!, m[6]!);
  if (y.lengthSq() < 1e-6) y.copy(upFallback);
  if (y.lengthSq() < 1e-6) y.set(0, 1, 0);
  y.normalize();
  const z = new THREE.Vector3(m[8]!, m[9]!, m[10]!);
  z.addScaledVector(y, -z.dot(y));
  if (z.lengthSq() < 1e-6) {
    z.set(Math.abs(y.z) < 0.9 ? 0 : 1, 0, Math.abs(y.z) < 0.9 ? 1 : 0);
    z.addScaledVector(y, -z.dot(y));
  }
  z.normalize();
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  return { x, y, z };
}

/** Builds anatomical cavity volumes, neck airways, armpit landmarks, and legacy `shouldOpen` fallback from the character's posed skeleton. */
export function buildCavityOptions(char: CharacterInstance): { cavity: CavityOptions; headCenter?: THREE.Vector3; headRadius?: number } {
  const cfg = SliceTuning.cavity;
  if (char.rig.bones.length <= HB.handR || char.rig.bones[HB.head]?.name !== 'head') {
    return {
      cavity: {
        trunkArea: cfg.trunkArea,
        headArea: cfg.headArea,
        rimWidth: cfg.rimWidth,
        bevelInset: cfg.bevelInset,
        bevelDepth: cfg.bevelDepth,
        buildLining: true,
      },
    };
  }
  const scale = char.rig.height / 1.85;
  const hips = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.hips]!.matrixWorld);
  const spine = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.spine]!.matrixWorld);
  const chest = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.chest]!.matrixWorld);
  const neck = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.neck]!.matrixWorld);
  const head = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.head]!.matrixWorld);

  const headFallback = head.clone().sub(neck);
  const headAx = boneAxes(char.bones[HB.head]!, headFallback);
  const headUp = headAx.y;
  const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
  const jawPos = head.clone().addScaledVector(headUp, 0.01 * scale);
  const headCenter = head.clone().addScaledVector(headUp, headRadius * 0.85);
  const craniumRadius = headRadius * 1.65;
  const craniumDistSq = craniumRadius * craniumRadius;

  const spineDir = spine.clone().sub(hips);
  if (spineDir.lengthSq() < 1e-6) spineDir.set(0, 1, 0);
  else spineDir.normalize();
  const spineAx = boneAxes(char.bones[HB.spine]!, spineDir);
  const chestFallback = neck.clone().sub(chest);
  const chestAx = boneAxes(char.bones[HB.chest]!, chestFallback.lengthSq() > 1e-6 ? chestFallback : spineDir);
  const neckAx = boneAxes(char.bones[HB.neck]!, headFallback.lengthSq() > 1e-6 ? headFallback : chestAx.y);

  const pelvisBot = hips.clone().addScaledVector(spineDir, -0.045 * scale);
  const neckLower = chest.clone().lerp(neck, 0.60);

  // Trunk segments (hips/pelvis -> spine -> chest -> upper ribcage).
  const trunkSegs: [number, number, number, number, number, number][] = [
    [pelvisBot.x, pelvisBot.y, pelvisBot.z, hips.x, hips.y, hips.z],
    [hips.x, hips.y, hips.z, spine.x, spine.y, spine.z],
    [spine.x, spine.y, spine.z, chest.x, chest.y, chest.z],
    [chest.x, chest.y, chest.z, neckLower.x, neckLower.y, neckLower.z],
  ];

  // Limb + neck segments so thick thighs/arms/neck stay solidly capped.
  const limbSegs: [number, number, number, number, number, number][] = [
    [neckLower.x, neckLower.y, neckLower.z, jawPos.x, jawPos.y, jawPos.z],
  ];
  const limbBones: readonly [number, number][] = [
    [HB.upperArmL, HB.foreArmL], [HB.foreArmL, HB.handL],
    [HB.upperArmR, HB.foreArmR], [HB.foreArmR, HB.handR],
    [HB.thighL, HB.shinL], [HB.shinL, HB.footL],
    [HB.thighR, HB.shinR], [HB.shinR, HB.footR],
  ];
  const pa = new THREE.Vector3();
  const pb = new THREE.Vector3();
  for (const [aIdx, bIdx] of limbBones) {
    const ba = char.bones[aIdx];
    const bb = char.bones[bIdx];
    if (!ba || !bb) continue;
    pa.setFromMatrixPosition(ba.matrixWorld);
    pb.setFromMatrixPosition(bb.matrixWorld);
    limbSegs.push([pa.x, pa.y, pa.z, pb.x, pb.y, pb.z]);
  }
  const maxTrunkDistSq = (0.26 * scale) ** 2;
  const headAlive = !char.severed.has('head');

  const shouldOpen = (area: number, center: THREE.Vector3): boolean => {
    if (headAlive) {
      const hdx = center.x - headCenter.x;
      const hdy = center.y - headCenter.y;
      const hdz = center.z - headCenter.z;
      const aboveJaw = (center.x - jawPos.x) * headUp.x + (center.y - jawPos.y) * headUp.y + (center.z - jawPos.z) * headUp.z;
      if (hdx * hdx + hdy * hdy + hdz * hdz <= craniumDistSq && aboveJaw >= -0.02 * scale) {
        return area >= cfg.headArea;
      }
    }
    if (area < cfg.trunkArea) return false;
    let bestTrunk = Infinity;
    for (let i = 0; i < trunkSegs.length; i++) {
      const s = trunkSegs[i]!;
      const d2 = distSqPointToSegment(center.x, center.y, center.z, s[0], s[1], s[2], s[3], s[4], s[5]);
      if (d2 < bestTrunk) bestTrunk = d2;
    }
    if (bestTrunk > maxTrunkDistSq) return false;
    let bestLimb = Infinity;
    for (let i = 0; i < limbSegs.length; i++) {
      const s = limbSegs[i]!;
      const d2 = distSqPointToSegment(center.x, center.y, center.z, s[0], s[1], s[2], s[3], s[4], s[5]);
      if (d2 < bestLimb) bestLimb = d2;
    }
    return bestTrunk <= bestLimb * 1.2;
  };

  // --- Anatomical Cavity Volumes ---
  // 1. Thoracic cavity: strictly inside the ribcage (pecs, deltoids, axilla, lats, thick posterior back & backpack stay solid).
  const thorBot = spine.clone().lerp(chest, 0.56);
  const thorTop = chest.clone().lerp(neck, 0.64);
  const thorSpan = thorBot.distanceTo(thorTop);
  const thorCenter = thorBot.clone().lerp(thorTop, 0.5).addScaledVector(chestAx.z, -0.006 * scale);
  const chestUpAxis = thorTop.clone().sub(thorBot);
  if (chestUpAxis.lengthSq() > 1e-6) {
    chestUpAxis.normalize();
    chestAx.y.copy(chestUpAxis);
    chestAx.z.addScaledVector(chestAx.y, -chestAx.z.dot(chestAx.y)).normalize();
    chestAx.x.crossVectors(chestAx.y, chestAx.z).normalize();
  }

  // 2. Abdominopelvic cavity: anterior visceral pocket below diaphragm tapering into the upper iliac basin above pelvic floor.
  //    Thick lumbar/erector-spinae back behind spine, lateral flanks, glutes, and lower pelvis stay 100% solid meat.
  const abBot = hips.clone().addScaledVector(spineDir, -0.038 * scale);
  const abTop = spine.clone().lerp(chest, 0.80);
  const abSpan = abBot.distanceTo(abTop);
  const abCenter = abBot.clone().lerp(abTop, 0.5).addScaledVector(spineAx.z, 0.034 * scale);
  const abUpAxis = abTop.clone().sub(abBot);
  if (abUpAxis.lengthSq() > 1e-6) {
    abUpAxis.normalize();
    spineAx.y.copy(abUpAxis);
    spineAx.z.addScaledVector(spineAx.y, -spineAx.z.dot(spineAx.y)).normalize();
    spineAx.x.crossVectors(spineAx.y, spineAx.z).normalize();
  }

  const volumes: CavityVolume[] = [
    {
      kind: 'thoracic',
      center: thorCenter,
      axisX: chestAx.x,
      axisY: chestAx.y,
      axisZ: chestAx.z,
      halfX: 0.122 * scale,
      halfY: Math.max(0.105 * scale, thorSpan * 0.52),
      halfZ: 0.098 * scale,
      taperBottom: 0.90,
      taperTop: 0.72,
      minWall: 0.014 * scale,
      bodyGroup: BodyGroup.trunk,
      backClipZ: -0.094 * scale,
    },
    {
      kind: 'abdominopelvic',
      center: abCenter,
      axisX: spineAx.x,
      axisY: spineAx.y,
      axisZ: spineAx.z,
      halfX: 0.098 * scale,
      halfY: Math.max(0.115 * scale, abSpan * 0.52),
      halfZ: 0.068 * scale,
      taperBottom: 0.54,
      taperTop: 0.98,
      minWall: 0.016 * scale,
      bodyGroup: BodyGroup.trunk,
      backClipZ: -0.060 * scale,
    },
  ];

  // 3. Cranial vault & conditional tight oral pocket (oral opens ONLY when near-plane teeth cross the slice plane).
  if (headAlive) {
    volumes.push(
      {
        kind: 'cranial',
        center: head.clone().addScaledVector(headAx.y, 0.086 * scale).addScaledVector(headAx.z, 0.008 * scale),
        axisX: headAx.x,
        axisY: headAx.y,
        axisZ: headAx.z,
        halfX: 0.066 * scale,
        halfY: 0.058 * scale,
        halfZ: 0.082 * scale,
        taperBottom: 0.88,
        taperTop: 0.70,
        minWall: 0.004 * scale,
        bodyGroup: BodyGroup.head,
      },
      {
        kind: 'oral',
        center: head.clone().addScaledVector(headAx.y, -0.012 * scale).addScaledVector(headAx.z, 0.055 * scale),
        axisX: headAx.x,
        axisY: headAx.y,
        axisZ: headAx.z,
        halfX: 0.032 * scale,
        halfY: 0.026 * scale,
        halfZ: 0.032 * scale,
        minWall: 0.006 * scale,
        bodyGroup: BodyGroup.head,
      },
    );
  }

  // --- Solid Neck Airway Lumens (trachea + flattened esophagus anterior to cervical vertebra) ---
  const neckBot = chest.clone().lerp(neck, 0.62);
  const neckTop = neck.clone().lerp(head, 0.64);
  const neckMid = neckBot.clone().lerp(neckTop, 0.5);
  const neckHalfY = Math.max(0.035 * scale, neckBot.distanceTo(neckTop) * 0.5);
  const neckDir = neckTop.clone().sub(neckBot);
  if (neckDir.lengthSq() > 1e-6) {
    neckDir.normalize();
    neckAx.y.copy(neckDir);
    neckAx.z.addScaledVector(neckAx.y, -neckAx.z.dot(neckAx.y)).normalize();
    neckAx.x.crossVectors(neckAx.y, neckAx.z).normalize();
  }
  const airways: AirwayLumen[] = [
    {
      center: neckMid.clone().addScaledVector(neckAx.z, 0.022 * scale),
      axisX: neckAx.x,
      axisY: neckAx.y,
      axisZ: neckAx.z,
      halfY: neckHalfY,
      rx: 0.0105 * scale,
      rz: 0.0095 * scale,
      ringKind: 'cartilage',
    },
    {
      center: neckMid.clone().addScaledVector(neckAx.z, 0.003 * scale),
      axisX: neckAx.x,
      axisY: neckAx.y,
      axisZ: neckAx.z,
      halfY: neckHalfY,
      rx: 0.0085 * scale,
      rz: 0.0046 * scale,
      ringKind: 'mucosa',
    },
  ];

  // --- Posed Vertebral Column Spline (matches addSpine() posterior offsets; refined to interiorGeo at slice time) ---
  const hipsAx = boneAxes(char.bones[HB.hips]!, spineDir);
  const makeSpineNode = (
    pos: THREE.Vector3,
    ax: { x: THREE.Vector3; y: THREE.Vector3; z: THREE.Vector3 },
    region: SpineNode['region'],
  ): SpineNode => ({
    pos,
    right: ax.x.clone().normalize(),
    forward: ax.z.clone().normalize(),
    up: ax.y.clone().normalize(),
    region,
  });
  const spineNodes: SpineNode[] = [
    makeSpineNode(
      hips.clone().addScaledVector(spineDir, -0.045 * scale).addScaledVector(hipsAx.z, -0.056 * scale),
      hipsAx,
      'sacral',
    ),
    makeSpineNode(
      hips.clone().addScaledVector(spineDir, 0.015 * scale).addScaledVector(hipsAx.z, -0.054 * scale),
      hipsAx,
      'sacral',
    ),
    makeSpineNode(
      hips.clone().lerp(spine, 0.55).addScaledVector(spineAx.z, -0.052 * scale),
      spineAx,
      'lumbar',
    ),
    makeSpineNode(
      spine.clone().lerp(chest, 0.25).addScaledVector(spineAx.z, -0.056 * scale),
      spineAx,
      'lumbar',
    ),
    makeSpineNode(
      spine.clone().lerp(chest, 0.65).addScaledVector(chestAx.z, -0.064 * scale),
      chestAx,
      'thoracic',
    ),
    makeSpineNode(
      chest.clone().lerp(neck, 0.25).addScaledVector(chestAx.z, -0.068 * scale),
      chestAx,
      'thoracic',
    ),
    makeSpineNode(
      chest.clone().lerp(neck, 0.62).addScaledVector(chestAx.z, -0.052 * scale),
      chestAx,
      'thoracic',
    ),
    makeSpineNode(
      chest.clone().lerp(neck, 0.85).addScaledVector(neckAx.z, -0.036 * scale),
      neckAx,
      'cervical',
    ),
    makeSpineNode(
      neck.clone().lerp(head, 0.32).addScaledVector(neckAx.z, -0.030 * scale),
      neckAx,
      'cervical',
    ),
    makeSpineNode(
      head.clone().addScaledVector(neckAx.y, 0.010 * scale).addScaledVector(neckAx.z, -0.030 * scale),
      neckAx,
      'cervical',
    ),
  ];
  // Re-orthonormalize each node's up tangent along the posed spline so oblique dot-products reflect curvature.
  for (let i = 0; i < spineNodes.length; i++) {
    const prev = spineNodes[Math.max(0, i - 1)]!.pos;
    const next = spineNodes[Math.min(spineNodes.length - 1, i + 1)]!.pos;
    const tang = next.clone().sub(prev);
    if (tang.lengthSq() > 1e-8) {
      const node = spineNodes[i]!;
      node.up.copy(tang.normalize());
      node.forward.addScaledVector(node.up, -node.forward.dot(node.up));
      if (node.forward.lengthSq() > 1e-8) node.forward.normalize();
      node.right.crossVectors(node.up, node.forward).normalize();
    }
  }
  const spineSpec: SpineCrossSectionSpec = { nodes: spineNodes, scale };

  // --- Shoulder / Armpit Landmarks for continuous single-loop arm+trunk divider below the glenohumeral joint ---
  const armpits: ArmpitInfo | undefined = char.bones[HB.upperArmL] && char.bones[HB.upperArmR]
    ? {
        left: new THREE.Vector3().setFromMatrixPosition(char.bones[HB.upperArmL]!.matrixWorld),
        right: new THREE.Vector3().setFromMatrixPosition(char.bones[HB.upperArmR]!.matrixWorld),
        up: chestAx.y.clone(),
        drop: 0.058 * scale,
      }
    : undefined;

  return {
    headCenter,
    headRadius: craniumRadius,
    cavity: {
      trunkArea: cfg.trunkArea,
      headArea: cfg.headArea,
      headCenter,
      headRadius: craniumRadius,
      shouldOpen,
      rimWidth: cfg.rimWidth,
      bevelInset: cfg.bevelInset,
      bevelDepth: cfg.bevelDepth,
      buildLining: true,
      volumes,
      airways,
      spine: spineSpec,
      armpits,
    },
  };
}

/** Pale fibres on grey. Vertex colour supplies the hue, so one texture serves muscle, fat and bone. */
function fleshTexture(): THREE.CanvasTexture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#b8b8b8';
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * n;
    const y = Math.random() * n;
    const a = 0.4 + (Math.random() - 0.5) * 0.7;
    const l = 10 + Math.random() * 34;
    const b = Math.random() < 0.6 ? 80 + Math.random() * 60 : 215 + Math.random() * 40;
    c.strokeStyle = `rgba(${b},${b},${b},0.5)`;
    c.lineWidth = 0.6 + Math.random() * 2;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Bright subtle wet-tissue fibre map for internal anatomy so bone ivory, teeth, organs, and brain keep full contrast. */
function interiorTexture(): THREE.CanvasTexture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#e8e8e8';
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 650; i++) {
    const x = Math.random() * n;
    const y = Math.random() * n;
    const a = 0.4 + (Math.random() - 0.5) * 0.9;
    const l = 8 + Math.random() * 28;
    const b = Math.random() < 0.55 ? 188 + Math.random() * 36 : 235 + Math.random() * 20;
    c.strokeStyle = `rgba(${b},${b},${b},0.38)`;
    c.lineWidth = 0.5 + Math.random() * 1.6;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Dark mottled wet meningeal tissue map for the inside of sliced craniums (deep bloody red clots + fine vessels). */
function skullLiningTexture(): THREE.CanvasTexture {
  const n = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = n;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#c4a8a8';
  c.fillRect(0, 0, n, n);
  for (let i = 0; i < 110; i++) {
    const x = Math.random() * n;
    const y = Math.random() * n;
    const r = 6 + Math.random() * 24;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    const dark = Math.random() < 0.65;
    g.addColorStop(0, dark ? 'rgba(55, 10, 12, 0.55)' : 'rgba(180, 75, 78, 0.28)');
    g.addColorStop(1, 'rgba(90, 20, 22, 0)');
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fill();
  }
  for (let i = 0; i < 240; i++) {
    let x = Math.random() * n;
    let y = Math.random() * n;
    let a = Math.random() * Math.PI * 2;
    c.strokeStyle = Math.random() < 0.7 ? 'rgba(35, 4, 6, 0.55)' : 'rgba(155, 35, 38, 0.35)';
    c.lineWidth = 0.6 + Math.random() * 1.4;
    c.beginPath();
    c.moveTo(x, y);
    for (let s = 0; s < 4; s++) {
      a += (Math.random() - 0.5) * 0.9;
      x += Math.cos(a) * (4 + Math.random() * 8);
      y += Math.sin(a) * (4 + Math.random() * 8);
      c.lineTo(x, y);
    }
    c.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Builds a `THREE.Skeleton` backed by a `BONE_TEXTURE_SIZE` zero-padded DataTexture matching `Character.ts`. */
export function makeSliceSkeleton(bones: THREE.Bone[], inverses: THREE.Matrix4[]): THREE.Skeleton {
  const skeleton = new THREE.Skeleton(bones, inverses);
  const size = BONE_TEXTURE_SIZE;
  const data = new Float32Array(size * size * 4);
  if (skeleton.boneMatrices) data.set(skeleton.boneMatrices);
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.FloatType);
  tex.needsUpdate = true;
  skeleton.boneMatrices = data;
  skeleton.boneTexture = tex;
  return skeleton;
}

const _rmBones = new Int32Array(4);
const _rmWeights = new Float32Array(4);

/** Remaps every vertex's `skinIndex` through `boneRemap`, merging duplicate bones and renormalizing weights to sum 255. */
function remapSkinAttributes(geo: THREE.BufferGeometry, boneRemap: Uint8Array): void {
  const siAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  if (!siAttr || !swAttr) return;
  const si = siAttr.array as Uint8Array;
  const sw = swAttr.array as Uint8Array;
  const count = siAttr.count;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    let m = 0;
    for (let k = 0; k < 4; k++) {
      const w = sw[o + k]!;
      if (w === 0) continue;
      const b = boneRemap[si[o + k]!] ?? boneRemap[0]!;
      let found = -1;
      for (let j = 0; j < m; j++) {
        if (_rmBones[j] === b) { found = j; break; }
      }
      if (found >= 0) _rmWeights[found]! += w;
      else { _rmBones[m] = b; _rmWeights[m] = w; m++; }
    }
    if (m === 0) {
      si[o] = boneRemap[0]!; si[o + 1] = 0; si[o + 2] = 0; si[o + 3] = 0;
      sw[o] = 255; sw[o + 1] = 0; sw[o + 2] = 0; sw[o + 3] = 0;
      continue;
    }
    // Sort descending by weight so slot 0 is always the dominant bone.
    for (let a = 1; a < m; a++) {
      const kb = _rmBones[a]!, kw = _rmWeights[a]!;
      let j = a - 1;
      while (j >= 0 && _rmWeights[j]! < kw) {
        _rmBones[j + 1] = _rmBones[j]!;
        _rmWeights[j + 1] = _rmWeights[j]!;
        j--;
      }
      _rmBones[j + 1] = kb;
      _rmWeights[j + 1] = kw;
    }
    let sum = 0;
    for (let k = 0; k < m; k++) sum += _rmWeights[k]!;
    const inv = sum > 0 ? 255 / sum : 0;
    let assigned = 0;
    for (let k = 0; k < 4; k++) {
      if (k < m) {
        si[o + k] = _rmBones[k]!;
        const q = Math.round(_rmWeights[k]! * inv);
        sw[o + k] = q;
        assigned += q;
      } else {
        si[o + k] = 0;
        sw[o + k] = 0;
      }
    }
    if (assigned !== 255) {
      const fix = sw[o]! + (255 - assigned);
      sw[o] = fix < 0 ? 0 : fix > 255 ? 255 : fix;
    }
  }
  siAttr.needsUpdate = true;
  swAttr.needsUpdate = true;
}

function ufFind(parent: Int32Array, x: number): number {
  let r = x;
  while (parent[r] !== r) r = parent[r]!;
  while (parent[x] !== r) {
    const n = parent[x]!;
    parent[x] = r;
    x = n;
  }
  return r;
}

/**
 * Locks every connected cut-opening loop cluster (cut-edge, rim, bevel, cap, and bone-disc vertices) to a single
 * dominant bone in `mask` so ragdoll joint flexing never tears, stretches, or spikes around the cut face. Also locks
 * near-plane interior anatomy caps and hollow cranium bowls to match. Returns the dominant bone of the largest loop.
 */
function lockCutLoops(
  side: CutSide,
  interiorGeo: THREE.BufferGeometry | null,
  cutPoint: THREE.Vector3,
  normal: THREE.Vector3,
  rigLen: number,
  fallbackBone: number,
  scale: number,
  headCenter?: THREE.Vector3,
  headRadius?: number,
  mask?: Uint8Array,
  extraPlanes?: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[],
): number {
  const geo = side.geometry;
  const rawCutMask = side.cutLoopVertices;
  const siAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!rawCutMask || !siAttr || !swAttr || !posAttr) return fallbackBone;

  const n = posAttr.count;
  const pos = posAttr.array as Float32Array;
  let cutMask: Uint8Array = rawCutMask;
  if (extraPlanes && extraPlanes.length > 1) {
    cutMask = new Uint8Array(rawCutMask);
    const ox = side.origin.x, oy = side.origin.y, oz = side.origin.z;
    const band = 0.015 * scale;
    for (let p = 0; p < extraPlanes.length; p++) {
      const pl = extraPlanes[p]!;
      const pnx = pl.normal.x, pny = pl.normal.y, pnz = pl.normal.z;
      const poff = pnx * pl.point.x + pny * pl.point.y + pnz * pl.point.z;
      for (let i = 0; i < n; i++) {
        if (cutMask[i] === 1) continue;
        const o3 = i * 3;
        const d = Math.abs((pos[o3]! + ox) * pnx + (pos[o3 + 1]! + oy) * pny + (pos[o3 + 2]! + oz) * pnz - poff);
        if (d <= band) cutMask[i] = 1;
      }
    }
  }
  const si = siAttr.array as Uint8Array;
  const sw = swAttr.array as Uint8Array;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  // Union cut-loop vertices connected by triangles.
  const idx = geo.getIndex();
  if (idx) {
    const arr = idx.array as ArrayLike<number>;
    for (let t = 0; t < idx.count; t += 3) {
      const a = arr[t]!, b = arr[t + 1]!, c = arr[t + 2]!;
      const ca = cutMask[a] === 1, cb = cutMask[b] === 1, cc = cutMask[c] === 1;
      if (ca && cb) {
        const ra = ufFind(parent, a), rb = ufFind(parent, b);
        if (ra !== rb) parent[rb] = ra;
      }
      if (cb && cc) {
        const rb = ufFind(parent, b), rc = ufFind(parent, c);
        if (rb !== rc) parent[rc] = rb;
      }
      if (ca && cc) {
        const ra = ufFind(parent, a), rc = ufFind(parent, c);
        if (ra !== rc) parent[rc] = ra;
      }
    }
  }
  // Also weld cut-loop vertices within 3 mm so UV seams across the cut rim join one cluster.
  const spatial = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    if (cutMask[i] !== 1) continue;
    const o3 = i * 3;
    const key = `${Math.round(pos[o3]! * 320)},${Math.round(pos[o3 + 1]! * 320)},${Math.round(pos[o3 + 2]! * 320)}`;
    const prev = spatial.get(key);
    if (prev === undefined) {
      spatial.set(key, i);
    } else {
      const ra = ufFind(parent, prev), rb = ufFind(parent, i);
      if (ra !== rb) parent[rb] = ra;
    }
  }

  // Accumulate per-cluster bone weights and centroids.
  interface LoopCluster { weights: Float32Array; count: number; cx: number; cy: number; cz: number; winBone: number; }
  const clusters = new Map<number, LoopCluster>();
  for (let i = 0; i < n; i++) {
    if (cutMask[i] !== 1) continue;
    const r = ufFind(parent, i);
    let cl = clusters.get(r);
    if (!cl) {
      cl = { weights: new Float32Array(rigLen), count: 0, cx: 0, cy: 0, cz: 0, winBone: fallbackBone };
      clusters.set(r, cl);
    }
    cl.count++;
    cl.cx += pos[i * 3]!;
    cl.cy += pos[i * 3 + 1]!;
    cl.cz += pos[i * 3 + 2]!;
    const o4 = i * 4;
    for (let k = 0; k < 4; k++) {
      const w = sw[o4 + k]!;
      if (w > 0) cl.weights[si[o4 + k]!]! += w;
    }
  }

  let bestAnchor = fallbackBone;
  let bestCount = -1;
  const loopLocks: { cx: number; cy: number; cz: number; bone: number }[] = [];
  for (const cl of clusters.values()) {
    let win = fallbackBone;
    let winW = -1;
    for (let b = 0; b < rigLen; b++) {
      if (cl.weights[b]! > winW) {
        winW = cl.weights[b]!;
        win = b;
      }
    }
    cl.winBone = win;
    const invC = 1 / Math.max(1, cl.count);
    loopLocks.push({ cx: cl.cx * invC, cy: cl.cy * invC, cz: cl.cz * invC, bone: win });
    if (cl.count > bestCount) {
      bestCount = cl.count;
      bestAnchor = win;
    }
  }

  // Lock every cut-loop vertex 100% onto its cluster's single winning bone.
  for (let i = 0; i < n; i++) {
    if (cutMask[i] !== 1) continue;
    const cl = clusters.get(ufFind(parent, i));
    if (!cl) continue;
    const o4 = i * 4;
    si[o4] = cl.winBone; si[o4 + 1] = 0; si[o4 + 2] = 0; si[o4 + 3] = 0;
    sw[o4] = 255; sw[o4 + 1] = 0; sw[o4 + 2] = 0; sw[o4 + 3] = 0;
  }
  siAttr.needsUpdate = true;
  swAttr.needsUpdate = true;

  // Lock near-plane interior anatomy caps and open cranium skull shells so interior anatomy never separates from the rim.
  if (interiorGeo) {
    const iPos = interiorGeo.getAttribute('position') as THREE.BufferAttribute | undefined;
    const iSiAttr = interiorGeo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const iSwAttr = interiorGeo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    if (iPos && iSiAttr && iSwAttr) {
      const ip = iPos.array as Float32Array;
      const isi = iSiAttr.array as Uint8Array;
      const isw = iSwAttr.array as Uint8Array;
      const ox = side.origin.x, oy = side.origin.y, oz = side.origin.z;
      const nx = normal.x, ny = normal.y, nz = normal.z;
      const planeOff = nx * cutPoint.x + ny * cutPoint.y + nz * cutPoint.z;
      const nearBand = 0.025 * scale;
      const maxLockDistSq = (0.18 * scale) ** 2;
      const lockHead = Boolean(interiorGeo.userData.hasSkullLining && headCenter && mask && mask[HB.head] === 1);
      const headR2 = ((headRadius ?? 0.22 * scale) * 1.15) ** 2;
      for (let i = 0; i < iPos.count; i++) {
        const o3 = i * 3;
        const lx = ip[o3]!, ly = ip[o3 + 1]!, lz = ip[o3 + 2]!;
        const wx = lx + ox, wy = ly + oy, wz = lz + oz;
        const o4 = i * 4;
        if (lockHead && headCenter) {
          const dx = wx - headCenter.x, dy = wy - headCenter.y, dz = wz - headCenter.z;
          if (dx * dx + dy * dy + dz * dz <= headR2) {
            isi[o4] = HB.head; isi[o4 + 1] = 0; isi[o4 + 2] = 0; isi[o4 + 3] = 0;
            isw[o4] = 255; isw[o4 + 1] = 0; isw[o4 + 2] = 0; isw[o4 + 3] = 0;
            continue;
          }
        }
        let d = Math.abs(wx * nx + wy * ny + wz * nz - planeOff);
        if (extraPlanes && extraPlanes.length > 1) {
          for (let p = 0; p < extraPlanes.length; p++) {
            const pl = extraPlanes[p]!;
            const dp = Math.abs(
              wx * pl.normal.x + wy * pl.normal.y + wz * pl.normal.z
              - (pl.normal.x * pl.point.x + pl.normal.y * pl.point.y + pl.normal.z * pl.point.z),
            );
            if (dp < d) d = dp;
          }
        }
        if (d <= nearBand) {
          let lockBone = isi[o4]!;
          let bestD2 = maxLockDistSq;
          for (let k = 0; k < loopLocks.length; k++) {
            const lk = loopLocks[k]!;
            const dx = lx - lk.cx, dy = ly - lk.cy, dz = lz - lk.cz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              lockBone = lk.bone;
            }
          }
          isi[o4] = lockBone; isi[o4 + 1] = 0; isi[o4 + 2] = 0; isi[o4 + 3] = 0;
          isw[o4] = 255; isw[o4 + 1] = 0; isw[o4 + 2] = 0; isw[o4 + 3] = 0;
        }
      }
      iSiAttr.needsUpdate = true;
      iSwAttr.needsUpdate = true;
    }
  }

  return bestAnchor;
}

/** Computes total vertex weight per bone on a baked geometry before cutting. */
function computeBoneWeights(geo: THREE.BufferGeometry, rigLen: number): Float32Array {
  const out = new Float32Array(rigLen);
  const siAttr = geo.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const swAttr = geo.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  if (!siAttr || !swAttr) return out;
  const si = siAttr.array as Uint8Array;
  const sw = swAttr.array as Uint8Array;
  const count = siAttr.count;
  for (let i = 0; i < count; i++) {
    const o = i * 4;
    for (let k = 0; k < 4; k++) {
      const w = sw[o + k]!;
      if (w > 0) {
        const b = si[o + k]!;
        if (b < rigLen) out[b]! += w / 255;
      }
    }
  }
  return out;
}

function sliceFxKindOf(machine: boolean, vaporize: boolean | undefined, burn: number): SliceFxKind {
  if (machine) return 'machine';
  if (vaporize) return 'vaporize';
  if (burn >= FireTuning.sootFrom) return 'sooted';
  return 'blood';
}

function spillBucketsFor(region: SliceRegion): readonly SpillBucket[] {
  switch (region) {
    case 'waist': return ['abdomen'];
    case 'chest': return ['chest'];
    case 'diagonal': return ['abdomen', 'chest'];
    case 'head': return ['head'];
    default: return [];
  }
}

function dedupeSpillPlan(plan: SliceSpillPlan, spilled: ReadonlySet<SpillBucket>): SliceSpillPlan {
  const buckets = spillBucketsFor(plan.region);
  if (buckets.length === 0) return plan;
  if (plan.region === 'diagonal') {
    const abGone = spilled.has('abdomen');
    const chGone = spilled.has('chest');
    if (abGone && chGone) {
      return { region: plan.region, organs: [], skipOrgans: 0, skipBrain: false, hangRopes: 0, spillRopes: 0, brains: 0, meatScraps: 0 };
    }
    if (!abGone && !chGone) return plan;
    const organs = plan.organs.filter(o => (abGone ? (o !== 'stomach' && o !== 'liver') : (o !== 'heart' && o !== 'lung')));
    let skipOrgans = plan.skipOrgans;
    if (abGone) skipOrgans &= ~((1 << Organ.stomach) | (1 << Organ.liver));
    if (chGone) skipOrgans &= ~((1 << Organ.heart) | (1 << Organ.lungL) | (1 << Organ.lungR));
    return {
      region: plan.region,
      organs,
      skipOrgans,
      skipBrain: false,
      hangRopes: abGone ? 0 : plan.hangRopes,
      spillRopes: abGone ? 0 : plan.spillRopes,
      brains: 0,
      meatScraps: 0,
    };
  }
  if (spilled.has(buckets[0]!)) {
    return { region: plan.region, organs: [], skipOrgans: 0, skipBrain: false, hangRopes: 0, spillRopes: 0, brains: 0, meatScraps: 0 };
  }
  return plan;
}

function planHasSpill(plan: SliceSpillPlan): boolean {
  return plan.organs.length > 0 || plan.hangRopes > 0 || plan.spillRopes > 0 || plan.brains > 0 || plan.meatScraps > 0;
}

function snapshotRig(char: CharacterInstance): SliceRigSnapshot {
  char.root.updateMatrixWorld(true);
  const rigLen = char.bones.length;
  const bonesLocalPos: THREE.Vector3[] = new Array(rigLen);
  const bonesLocalQuat: THREE.Quaternion[] = new Array(rigLen);
  const bonesWorld: THREE.Matrix4[] = new Array(rigLen);
  const bonesPos: THREE.Vector3[] = new Array(rigLen);
  for (let b = 0; b < rigLen; b++) {
    const bone = char.bones[b]!;
    bonesLocalPos[b] = bone.position.clone();
    bonesLocalQuat[b] = bone.quaternion.clone();
    bonesWorld[b] = bone.matrixWorld.clone();
    bonesPos[b] = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);
  }
  const parentRootWorld = (char.bones[0]?.parent?.matrixWorld ?? char.root.matrixWorld).clone();
  const hipsY = bonesWorld[HB.hips] ? bonesWorld[HB.hips]!.elements[13]! : 0;
  return {
    rig: char.rig,
    severed: new Set(char.severed),
    bonesLocalPos,
    bonesLocalQuat,
    bonesWorld,
    bonesPos,
    parentRootWorld,
    hipsY,
    scale: char.rig.height / 1.85,
  };
}

function classifySliceRegionFromSnapshot(snap: SliceRigSnapshot, point: THREE.Vector3, normal: THREE.Vector3): SliceRegion {
  if (snap.rig.bones.length <= HB.handR || snap.rig.bones[HB.head]?.name !== 'head') return 'none';
  const scale = snap.scale;
  const nLen = normal.length();
  const n = nLen > 1e-6 ? _bTmp.copy(normal).divideScalar(nLen) : _bTmp.set(0, 1, 0);

  _bHips.copy(snap.bonesPos[HB.hips]!);
  _bSpine.copy(snap.bonesPos[HB.spine]!);
  _bChest.copy(snap.bonesPos[HB.chest]!);
  _bNeck.copy(snap.bonesPos[HB.neck]!);
  _bHead.copy(snap.bonesPos[HB.head]!);

  const hm = snap.bonesWorld[HB.head]!.elements;
  _bHeadUp.set(hm[4]!, hm[5]!, hm[6]!);
  if (_bHeadUp.lengthSq() < 1e-6) _bHeadUp.copy(_bHead).sub(_bNeck);
  _bHeadUp.normalize();

  const headRadius = snap.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
  _bJaw.copy(_bHead).addScaledVector(_bHeadUp, 0.01 * scale);
  _bCrown.copy(_bHead).addScaledVector(_bHeadUp, headRadius * 1.95);
  _bHeadCenter.copy(_bHead).addScaledVector(_bHeadUp, headRadius * 0.9);

  _bTmp2.copy(_bSpine).sub(_bHips);
  if (_bTmp2.lengthSq() < 1e-6) _bTmp2.set(0, 1, 0);
  else _bTmp2.normalize();
  _bPelvisBot.copy(_bHips).addScaledVector(_bTmp2, -0.09 * scale);
  _bSpineMid.copy(_bSpine).lerp(_bChest, 0.32);
  _bChestBot.copy(_bSpine).lerp(_bChest, 0.48);
  _bChestTop.copy(_bChest).lerp(_bNeck, 0.45);

  const trunkR = 0.13 * scale;
  const bellyHit = !snap.severed.has('abdomen') && planeHitsCylinder(point, n, _bPelvisBot, _bSpineMid, trunkR);
  const chestHit = !snap.severed.has('chest') && planeHitsCylinder(point, n, _bChestBot, _bChestTop, trunkR);
  const headHit = !snap.severed.has('head') && planeHitsCylinder(point, n, _bJaw, _bCrown, headRadius * 0.65);
  const neckHit = !snap.severed.has('head') && planeHitsCylinder(point, n, _bChestTop, _bJaw, 0.05 * scale);

  if (bellyHit && chestHit) return 'diagonal';
  if (bellyHit) return 'waist';
  if (chestHit) return 'chest';
  if (headHit) return 'head';
  if (neckHit) return 'neck';

  const info = rigInfo(snap.rig);
  for (let i = HB.upperArmL; i < info.count; i++) {
    const def = snap.rig.bones[i]!;
    if (snap.severed.has(def.region)) continue;
    const p = def.parent;
    if (p < 0) continue;
    if (planeHitsCylinder(point, n, snap.bonesPos[p]!, snap.bonesPos[i]!, (def.hit?.radius ?? 0.05 * scale) * 0.8)) {
      return 'limb';
    }
  }
  return 'none';
}

function crossingsFromSnapshot(snap: SliceRigSnapshot, point: THREE.Vector3, normal: THREE.Vector3): BoneCrossing[] {
  const out: BoneCrossing[] = [];
  const info = rigInfo(snap.rig);
  const defs = snap.rig.bones;
  for (let i = 0; i < info.count; i++) {
    const kids = info.children[i]!;
    const r = (defs[i]!.hit?.radius ?? 0) * 0.34;
    if (r <= 0 || snap.severed.has(defs[i]!.region)) continue;
    const vi = snap.bonesPos[i]!;
    const a = (vi.x - point.x) * normal.x + (vi.y - point.y) * normal.y + (vi.z - point.z) * normal.z;
    for (const k of kids) {
      const vk = snap.bonesPos[k]!;
      const b = (vk.x - point.x) * normal.x + (vk.y - point.y) * normal.y + (vk.z - point.z) * normal.z;
      if (a > 0 === b > 0) continue;
      const t = a / (a - b);
      out.push({
        x: vi.x + (vk.x - vi.x) * t, y: vi.y + (vk.y - vi.y) * t, z: vi.z + (vk.z - vi.z) * t, radius: r,
      });
    }
  }
  return out;
}

const _segEye = new THREE.Vector3();
const _segPt = new THREE.Vector3();
const _segTmp: number[] = [];

/**
 * Extracts all 360-degree outer-skin intersection segments where `(point, normal)` crosses `geometry`, returned in world
 * coordinates as packed `ax ay az bx by bz nx ny nz` tuples. When `outerSkinOnly` is true on a sliced half geometry,
 * only group 0 (the outer skin) is intersected so cap/cavity triangles never generate interior seams or sprays.
 */
function extractCutSegmentsFromGeo(
  geometry: THREE.BufferGeometry,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  originOffset: THREE.Vector3 | null,
  outerSkinOnly: boolean,
  out: number[],
): number {
  const posAttr = geometry.getAttribute('position');
  if (!posAttr) return 0;
  const norAttr = geometry.getAttribute('normal');
  const idxAttr = geometry.getIndex();
  const posArr = posAttr.array as ArrayLike<number>;
  const norArr = norAttr ? (norAttr.array as ArrayLike<number>) : null;
  let indexArr: ArrayLike<number> | null = idxAttr ? (idxAttr.array as ArrayLike<number>) : null;
  let triangles = (idxAttr ? idxAttr.count : posAttr.count) / 3;
  if (outerSkinOnly && geometry.groups.length > 0 && idxAttr) {
    const g0 = geometry.groups[0]!;
    if (g0.start === 0) {
      triangles = Math.floor(g0.count / 3);
    } else {
      const sub = new Uint32Array(g0.count);
      const src = idxAttr.array as ArrayLike<number>;
      for (let i = 0; i < g0.count; i++) sub[i] = src[g0.start + i]!;
      indexArr = sub;
      triangles = Math.floor(g0.count / 3);
    }
  }
  if (triangles <= 0) return 0;
  if (originOffset) _segPt.copy(point).sub(originOffset);
  else _segPt.copy(point);
  _segEye.copy(_segPt).addScaledVector(normal, 1);
  const count = planeSegments(posArr, indexArr, triangles, _segPt, normal, _segEye, -2, _segTmp, norArr);
  if (count === 0) return 0;
  const ox = originOffset ? originOffset.x : 0;
  const oy = originOffset ? originOffset.y : 0;
  const oz = originOffset ? originOffset.z : 0;
  for (let i = 0; i < _segTmp.length; i += 9) {
    out.push(
      _segTmp[i]! + ox, _segTmp[i + 1]! + oy, _segTmp[i + 2]! + oz,
      _segTmp[i + 3]! + ox, _segTmp[i + 4]! + oy, _segTmp[i + 5]! + oz,
      _segTmp[i + 6]!, _segTmp[i + 7]!, _segTmp[i + 8]!,
    );
  }
  return count;
}

function aabbCrossesPlane(side: CutSide, point: THREE.Vector3, normal: THREE.Vector3): boolean {
  const cx = side.origin.x + (side.min.x + side.max.x) * 0.5;
  const cy = side.origin.y + (side.min.y + side.max.y) * 0.5;
  const cz = side.origin.z + (side.min.z + side.max.z) * 0.5;
  const ex = (side.max.x - side.min.x) * 0.5;
  const ey = (side.max.y - side.min.y) * 0.5;
  const ez = (side.max.z - side.min.z) * 0.5;
  const dist = (cx - point.x) * normal.x + (cy - point.y) * normal.y + (cz - point.z) * normal.z;
  const r = ex * Math.abs(normal.x) + ey * Math.abs(normal.y) + ez * Math.abs(normal.z) + 0.002;
  return Math.abs(dist) <= r;
}

function computeSlideDir(normal: THREE.Vector3, bladeDir: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  out.set(0, -1, 0).addScaledVector(normal, normal.y);
  if (out.lengthSq() < 0.02) out.copy(bladeDir).addScaledVector(normal, -bladeDir.dot(normal));
  if (out.lengthSq() < 1e-4) out.set(1, 0, 0);
  return out.normalize();
}

/**
 * Classifies which rig bones belong to a cut piece, verifies it carries `>= 2` ragdoll rigid bodies, remaps
 * out-of-mask vertex weights, locks cut-opening loops to prevent tearing, and snapshots cut-time bone inverses for
 * an exact zero-pop Phase 3 `Rag` handoff. Returns null for single-bone pieces (e.g. skullcaps, severed hands/heads).
 */
function prepareRagSliceFromSnapshot(
  snap: SliceRigSnapshot,
  side: CutSide,
  interiorGeo: THREE.BufferGeometry | null,
  totalBoneWeight: Float32Array,
  cutPoint: THREE.Vector3,
  normal: THREE.Vector3,
  isUpper: boolean,
  skin: THREE.Material,
  seed: number,
  headCenter?: THREE.Vector3,
  headRadius?: number,
  extraPlanes?: readonly { point: THREE.Vector3; normal: THREE.Vector3 }[],
): RagSlicePrep | null {
  const defs = snap.rig.bones;
  const rigLen = defs.length;
  if (rigLen < 2 || !side.geometry.getAttribute('skinIndex')) return null;

  const pieceWeight = computeBoneWeights(side.geometry, rigLen);
  const owned = new Uint8Array(rigLen);
  for (let b = 0; b < rigLen; b++) {
    if (snap.severed.has(defs[b]!.region)) continue;
    const tot = totalBoneWeight[b]!;
    if (tot <= 0) continue;
    if (pieceWeight[b]! >= Math.max(1.5, tot * 0.30)) owned[b] = 1;
  }

  // Bridge any parent bone that connects >= 2 owned child subtrees inside this piece (e.g. `chest` connecting
  // `head` + `upperArmL` + `upperArmR` on a chest slice).
  const ownedKids = new Uint8Array(rigLen);
  for (let b = rigLen - 1; b >= 1; b--) {
    if (owned[b] || ownedKids[b]! > 0) {
      const p = defs[b]!.parent;
      if (p >= 0 && !snap.severed.has(defs[p]!.region)) ownedKids[p]!++;
    }
  }
  for (let b = 0; b < rigLen; b++) {
    if (!owned[b] && ownedKids[b]! >= 2 && pieceWeight[b]! > 0.1) owned[b] = 1;
  }

  // Find connected tree components among `owned` bones; keep the one with the most `ragdoll === 'body'` bones.
  let bestRoot = -1;
  let bestBodies = 0;
  let bestWeight = 0;
  let bestMask: Uint8Array | null = null;
  for (let r = 0; r < rigLen; r++) {
    if (!owned[r]) continue;
    const p = defs[r]!.parent;
    if (p >= 0 && owned[p]) continue; // Not a component root.
    const comp = new Uint8Array(rigLen);
    comp[r] = 1;
    let bodies = defs[r]!.ragdoll === 'body' ? 1 : 0;
    let wt = pieceWeight[r]!;
    for (let b = r + 1; b < rigLen; b++) {
      if (!owned[b]) continue;
      const bp = defs[b]!.parent;
      if (bp >= 0 && comp[bp]) {
        comp[b] = 1;
        if (defs[b]!.ragdoll === 'body') bodies++;
        wt += pieceWeight[b]!;
      }
    }
    if (bodies > bestBodies || (bodies === bestBodies && wt > bestWeight)) {
      bestRoot = r;
      bestBodies = bodies;
      bestWeight = wt;
      bestMask = comp;
    }
  }

  if (bestRoot < 0 || !bestMask || bestBodies < 2) return null;

  // Build out-of-mask bone remap table: walk up ancestors to first bone in `mask`, fallback to `chainRoot`.
  const boneRemap = new Uint8Array(rigLen);
  for (let b = 0; b < rigLen; b++) {
    let cur = b;
    while (cur >= 0 && !bestMask[cur]) cur = defs[cur]!.parent;
    boneRemap[b] = cur >= 0 ? cur : bestRoot;
  }
  remapSkinAttributes(side.geometry, boneRemap);
  if (interiorGeo) remapSkinAttributes(interiorGeo, boneRemap);

  const scale = snap.scale;
  const anchorBone = lockCutLoops(side, interiorGeo, cutPoint, normal, rigLen, bestRoot, scale, headCenter, headRadius, bestMask, extraPlanes);

  // Snapshot exact cut-time local transforms and world inverses: `B_cut[b]^{-1} * Translate(side.origin)`.
  const translateOrigin = new THREE.Matrix4().makeTranslation(side.origin.x, side.origin.y, side.origin.z);
  const localPos: THREE.Vector3[] = new Array(rigLen);
  const localQuat: THREE.Quaternion[] = new Array(rigLen);
  const boneInverses: THREE.Matrix4[] = new Array(rigLen);
  for (let b = 0; b < rigLen; b++) {
    localPos[b] = snap.bonesLocalPos[b]!.clone();
    localQuat[b] = snap.bonesLocalQuat[b]!.clone();
    boneInverses[b] = snap.bonesWorld[b]!.clone().invert().multiply(translateOrigin);
  }
  const parentRootWorld = snap.parentRootWorld.clone();

  // Detect upright standing legs so we give them a tiny asymmetric knee-buckle nudge on handoff.
  const hasLegs = rigLen > HB.shinR
    && bestMask[HB.hips] === 1
    && bestMask[HB.thighL] === 1 && bestMask[HB.shinL] === 1
    && bestMask[HB.thighR] === 1 && bestMask[HB.shinR] === 1;
  const buckleLegs = hasLegs && snap.hipsY > 0.68 * scale;

  return {
    rig: snap.rig,
    chainRoot: bestRoot,
    anchorBone,
    mask: bestMask,
    bodyCount: bestBodies,
    localPos,
    localQuat,
    parentRootWorld,
    boneInverses,
    skin,
    buckleLegs,
    isUpper,
    scale,
    seed,
  };
}

function raySphere(o: THREE.Vector3, d: THREE.Vector3, cx: number, cy: number, cz: number, r: number): number {
  const ox = o.x - cx, oy = o.y - cy, oz = o.z - cz;
  const b = ox * d.x + oy * d.y + oz * d.z;
  const c = ox * ox + oy * oy + oz * oz - r * r;
  if (c <= 0) return 0;
  if (b > 0) return -1;
  const disc = b * b - c;
  if (disc < 0) return -1;
  return -b - Math.sqrt(disc);
}

const _mHalf = new THREE.Matrix4();
const _mDelta = new THREE.Matrix4();
const _mTransNegOrigin = new THREE.Matrix4();
const _mRootWorld = new THREE.Matrix4();
const _mBoneInv = new THREE.Matrix4();
const _sScale = new THREE.Vector3();
const _qIdentity = new THREE.Quaternion();
const _bPos = new THREE.Vector3();
const _bRight = new THREE.Vector3();
const _com = new THREE.Vector3();
const _zero = { x: 0, y: 0, z: 0 };
const _yAxis = { x: 0, y: 1, z: 0 };

function hullOrCuboid(R: typeof RAPIER, side: CutSide): RAPIER.ColliderDesc {
  return R.ColliderDesc.convexHull(side.hull)
    ?? R.ColliderDesc.cuboid(
      Math.max((side.max.x - side.min.x) * 0.5, 0.015),
      Math.max((side.max.y - side.min.y) * 0.5, 0.015),
      Math.max((side.max.z - side.min.z) * 0.5, 0.015),
    ).setTranslation(
      (side.min.x + side.max.x) * 0.5,
      (side.min.y + side.max.y) * 0.5,
      (side.min.z + side.max.z) * 0.5,
    );
}

export class SliceField {
  private halves: Half[] = [];
  private held: HeldSlice[] = [];
  private lastHeld: HeldSlice | null = null;
  private heldSerial = 1;
  private nextSliceGroup = 1;
  private readonly siblingJoints: { joint: RAPIER.ImpulseJoint; handleA: number; handleB: number; until: number }[] = [];
  private capMaterial: THREE.Material | null = null;
  private cavityWallMaterial: THREE.Material | null = null;
  private interiorMaterial: THREE.Material | null = null;
  private interiorFrontMaterial: THREE.Material | null = null;
  private skullInnerMaterial: THREE.Material | null = null;
  private seamBloodMat: THREE.Material | null = null;
  private seamVaporMat: THREE.Material | null = null;
  private seamMachineMat: THREE.Material | null = null;
  private seamSootMat: THREE.Material | null = null;
  private readonly welds = new WeakMap<object, Int32Array>();
  private sliceFrame = -1;
  private slicesThisFrame = 0;
  private spillSerial = 1;
  lastDistance = 0;
  /** Cost of the last cut in milliseconds (outer skin cut + interior bake/cut when active). */
  lastCutMs = 0;
  /** Cost of the interior bake + clip portion of the last cut in milliseconds (0 on flat fallback). */
  lastInteriorCutMs = 0;
  /** Interior LOD tier chosen on the last cut. */
  lastInteriorLod: InteriorLod = 'flat';
  /** Total clipped interior triangles produced on the last cut. */
  lastInteriorTriangles = 0;
  /** Fired once per cut when `releaseAt` elapses so gore spills guts, organs, and brain halves. */
  onSpill: ((event: SliceSpillEvent) => void) | null = null;
  /** Fired when a half starts sinking or is removed so hanging gut ropes drop cleanly instead of floating. */
  onDrop: ((owner: THREE.Object3D) => void) | null = null;
  /** Fired when a half hands off from rigid `InstancedMesh` to live `Rag` so hanging ropes re-anchor onto its bone. */
  onReanchor: ((oldOwner: THREE.Object3D, newTarget: THREE.Object3D, newOwner: THREE.Object3D) => void) | null = null;
  /** Dynamic, progressive Overgrowth-style cut-seam bleeding and clothing/body staining pool. */
  readonly seamBleed: SliceSeamBleed;
  private readonly strands = new SliceStrands();
  /** Fired when a half is permanently removed so surface blood can release any slice blood layer. */
  onRemove: ((half: Half) => void) | null = null;

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly impacts: ImpactEvents, private readonly trail: GibTrail | null = null, private readonly spurts?: SpurtField) {
    this.cavityWall();
    this.seamBleed = new SliceSeamBleed(blood);
    this.seamBleed.onEvictGroup = (group) => {
      for (const held of this.held) {
        if (held.bleedGroup === group) {
          held.bleedGroup = null;
          held.skin = group.baseSkin;
        }
      }
    };
  }

  private startArtery(h: Half): void {
    const a = h.artery;
    if (!a || a.id || !this.spurts || h.dry || h.sear) return;
    a.id = a.primary
      ? this.spurts.start(h.mesh, a.offset, a.axis, h.mesh, 2.45, 1.32, 0.095, 1.94)
      : this.spurts.start(h.mesh, a.offset, a.axis, h.mesh, 1.55, 1.14, 0.095, 1.73);
  }

  /** Acquires a pooled cut-seam blood layer for an eligible organic victim (skipping machines, vaporized, and cold burnt corpses). */
  private startSeamBleed(
    char: CharacterInstance,
    baseSkin: THREE.Material,
    planes: readonly CutPlane[],
    burn: number,
    machine: boolean,
    vaporize: boolean | undefined,
  ): SliceBloodGroup | null {
    if (machine || vaporize || burn >= FireTuning.sootFrom) return null;
    const host = char as unknown as { a?: { interior?: unknown; bloodPool?: BloodSurfacePool } };
    if (host.a && !host.a.interior) return null;
    const lib = this.ctx.characters as unknown as { bloodPool?: BloodSurfacePool } | undefined;
    const srcPool = lib?.bloodPool ?? host.a?.bloodPool ?? null;
    const srcLayer = srcPool ? srcPool.layerOf(char) : -1;
    return this.seamBleed.beginVictim(baseSkin, planes, srcPool, srcLayer);
  }

  get count(): number {
    return this.halves.length;
  }

  /** Number of unreleased held sliced bodies currently in the pre-separation grace window. */
  get heldCount(): number {
    let n = 0;
    for (const h of this.held) if (!h.released) n++;
    return n;
  }

  /** Number of active temporary cut-seam ribbon meshes currently mounted in the scene. */
  get activeSeamCount(): number {
    let n = 0;
    for (const h of this.held) {
      for (const c of h.cuts) if (c.seamMesh && c.seamMesh.parent) n++;
    }
    return n;
  }

  /** Number of live (not sinking, not vaporizing) halves that carry real interior anatomy. */
  get interiorCount(): number {
    let n = 0;
    for (const h of this.halves) if ((h.interior || h.interiorSkin || h.hipsInterior) && h.sinking < 0 && h.vapor < 0) n++;
    return n;
  }

  /** Number of active or scheduled multi-bone ragdolled sliced halves. */
  get ragCount(): number {
    let n = 0;
    for (const h of this.halves) {
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      if (h.rag?.active || h.ragAt > 0) n++;
    }
    return n;
  }

  private seamMaterialFor(kind: SliceFxKind): THREE.Material {
    if (kind === 'vaporize') {
      this.seamVaporMat ??= new THREE.MeshBasicMaterial({
        color: new THREE.Color(2.4, 0.78, 0.16),
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
        side: THREE.DoubleSide,
      });
      return this.seamVaporMat;
    }
    if (kind === 'machine') {
      this.seamMachineMat ??= new THREE.MeshBasicMaterial({
        color: new THREE.Color(1.3, 0.62, 0.14),
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
        side: THREE.DoubleSide,
      });
      return this.seamMachineMat;
    }
    if (kind === 'sooted') {
      this.seamSootMat ??= new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.06, 0.04, 0.035),
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -16,
        side: THREE.DoubleSide,
      });
      return this.seamSootMat;
    }
    this.seamBloodMat ??= new THREE.MeshBasicMaterial({
      vertexColors: true,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -16,
      side: THREE.DoubleSide,
    });
    return this.seamBloodMat;
  }

  /** Builds a crisp world-space cut-seam ribbon lifted slightly off the held body's skin. */
  private seamGeometry(segments: readonly number[], normal: THREE.Vector3, kind: SliceFxKind): THREE.BufferGeometry | null {
    const segCount = Math.floor(segments.length / 9);
    if (segCount === 0) return null;
    const pos: number[] = [];
    const nor: number[] = [];
    // Only the centre of a bloody slice needs bridging. The two torn lips live on the pieces.
    const width = kind === 'blood' ? 0.0036 : kind === 'vaporize' ? 0.011 : 0.009;
    const lift = kind === 'blood' ? 0.0018 : 0.0042;
    ribbon(segments, 0, segCount, normal, width, lift, pos, nor);
    if (pos.length < 9) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    if (kind === 'blood') {
      const color = new Float32Array(pos.length);
      for (let i = 0; i < segCount; i++) {
        // A glint along one wall of the slit, broken up by the angle of the surface.
        const glint = 0.38 + 0.31 * Math.abs(segments[i * 9 + 7]!);
        for (let k = 0; k < 6; k++) {
          const j = (i * 6 + k) * 3;
          const red = k === 0 || k === 3 || k === 5 ? 0.04 : glint;
          color[j] = red;
          color[j + 1] = red * 0.016;
          color[j + 2] = red * 0.024;
        }
      }
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    }
    geo.computeBoundingSphere();
    return geo;
  }

  private makeSeamMesh(segments: readonly number[], normal: THREE.Vector3, kind: SliceFxKind, prepared?: THREE.BufferGeometry): THREE.Mesh | null {
    const geo = prepared ?? this.seamGeometry(segments, normal, kind);
    if (!geo) return null;
    const mesh = new THREE.Mesh(geo, this.seamMaterialFor(kind));
    mesh.name = 'gore.sliceSeam';
    mesh.renderOrder = 2;
    mesh.frustumCulled = false;
    this.ctx.render.scene.add(mesh);
    return mesh;
  }

  private disposeHeldSeams(held: HeldSlice): void {
    for (const c of held.cuts) {
      if (!c.seamMesh) continue;
      c.seamMesh.removeFromParent();
      c.seamMesh.geometry.dispose();
      c.seamMesh = null;
    }
  }

  private cap(): THREE.Material {
    if (this.capMaterial) return this.capMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      // No canvas in Node, where the tests cut bodies: the vertex colours carry the cut face alone there.
      map: typeof document === 'undefined' ? null : fleshTexture(), vertexColors: true, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.18,
      // Wet, and with a breath of its own red: a torn face is what says a piece was a body, and in a dark, blue-lit map a
      // matt dark red face on a dark floor read as nothing (the gore update's G2).
      emissive: new THREE.Color(0x2c0406),
    });
    // The cut face of a burnt piece is cooked, not wet (cooked.ts).
    cookable(m);
    // Fresh organic blade slices bleed in on pale skin/fat rims (gated by instanceColor.b / SLICE_META_TEXEL; zero work on gibs/energy blade).
    cutBleedable(m);
    const cookHook = m.onBeforeCompile;
    const prevKey = m.customProgramCacheKey?.bind(m);
    m.onBeforeCompile = (shader, renderer) => {
      cookHook(shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vCapP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCapP = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vCapP;
float capMuscleH = 0.0;
float capMeatMask = 0.0;
float capHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.17, 0.29, 0.41));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float capNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(capHash(i), capHash(i + vec3(1, 0, 0)), f.x), mix(capHash(i + vec3(0, 1, 0)), capHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(capHash(i + vec3(0, 0, 1)), capHash(i + vec3(1, 0, 1)), f.x), mix(capHash(i + vec3(0, 1, 1)), capHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z) * 2.0 - 1.0;
}`)
        .replace('#include <map_fragment>', `{
#ifdef USE_COLOR
  vec3 capRawC = vColor.rgb;
  capMeatMask = smoothstep(0.14, 0.30, capRawC.r - max(capRawC.g, capRawC.b));
#else
  capMeatMask = 1.0;
#endif
  vec3 capPreMap = diffuseColor.rgb;
#include <map_fragment>
  diffuseColor.rgb = mix(capPreMap, diffuseColor.rgb, capMeatMask * 0.85);
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
if (capMeatMask > 0.001) {
  vec3 cp = vCapP;
  float warp = capNoise(cp * 26.0 + 1.7);
  // Cross-section muscle fascicle bundles, marbling/endomysium septa, deep blood clefts, and fine wet stipple.
  float fasc = capNoise(cp * 92.0 + warp * 1.15);
  float fine = capNoise(cp * 225.0 + warp * 0.85);
  float lobe = capNoise(cp * 38.0 + 4.3);
  float cleft = smoothstep(0.24, -0.52, fasc * 0.65 + fine * 0.35);
  float septa = 1.0 - smoothstep(0.0, 0.14, abs(capNoise(cp * 62.0 + warp * 1.45)));
  vec3 meatCol = diffuseColor.rgb * (1.0 + fine * 0.28 + lobe * 0.26);
  meatCol = mix(meatCol, meatCol * vec3(0.22, 0.05, 0.07), cleft * 0.72);
  meatCol = mix(meatCol, vec3(0.72, 0.38, 0.34), clamp(septa * 0.16 + smoothstep(0.76, 0.94, capNoise(cp * 115.0 + warp * 1.2 + 7.1)) * 0.30, 0.0, 0.42));
  diffuseColor.rgb = mix(diffuseColor.rgb, meatCol, capMeatMask);
  capMuscleH = (fine * 0.26 + fasc * 0.20 - 0.78 * cleft) * capMeatMask;
}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= capMeatMask * clamp(0.72 + capMuscleH * 0.55, 0.28, 1.35);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = mix(0.76, clamp(roughnessFactor - capMuscleH * 0.06, 0.14, 0.85), capMeatMask);`)
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
#ifdef USE_CLEARCOAT
material.clearcoat *= mix(0.08, 1.0, capMeatMask);
#endif`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
if (capMeatMask > 0.01) {
  vec3 csx = dFdx(-vViewPosition);
  vec3 csy = dFdy(-vViewPosition);
  vec3 cr1 = cross(csy, normal);
  vec3 cr2 = cross(normal, csx);
  float cdet = dot(csx, cr1);
  vec2 cdh = vec2(dFdx(capMuscleH), dFdy(capMuscleH)) * 0.0014;
  vec3 cgrad = sign(cdet) * (cdh.x * cr1 + cdh.y * cr2);
  normal = normalize(abs(cdet) * normal - cgrad);
}`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.55 * capMeatMask));
#endif`);
    };
    m.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}:op2-cut-cap`;
    // On rigid pieces and on the ones that still bend.
    this.capMaterial = shareAcrossMeshes(this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m);
    return this.capMaterial;
  }

  /** BackSide glistening procedural 3D fibrous red cut-muscle lining so open cavities, slivers, and inner walls read as wet muscle tissue. */
  private cavityWall(): THREE.Material {
    if (this.cavityWallMaterial) return this.cavityWallMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0.46, 0.028, 0.032),
      roughness: 0.22,
      metalness: 0,
      clearcoat: 0.92,
      clearcoatRoughness: 0.18,
      emissive: new THREE.Color(0x320507),
      side: THREE.BackSide,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 2,
    });
    cookable(m);
    const cookHook = m.onBeforeCompile;
    m.onBeforeCompile = (shader, renderer) => {
      cookHook(shader, renderer);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vMuscleP;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMuscleP = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>
varying vec3 vMuscleP;
float muscleH = 0.0;
float muscleHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.23, 0.37));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float muscleNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(muscleHash(i), muscleHash(i + vec3(1, 0, 0)), f.x), mix(muscleHash(i + vec3(0, 1, 0)), muscleHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(muscleHash(i + vec3(0, 0, 1)), muscleHash(i + vec3(1, 0, 1)), f.x), mix(muscleHash(i + vec3(0, 1, 1)), muscleHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z) * 2.0 - 1.0;
}`)
        .replace('#include <color_fragment>', `#include <color_fragment>
{
  vec3 mp = vMuscleP;
  float warp = muscleNoise(mp * 22.0 + 3.0);
  // Striated muscle fascicles running longitudinally with cross-section bundle stipple, dark clefts, and pale fascia threads.
  float grain = muscleNoise(vec3(mp.x * 240.0, mp.y * 44.0, mp.z * 240.0) + warp * 0.85);
  float strand = muscleNoise(vec3(mp.x * 360.0, mp.y * 28.0, mp.z * 360.0) + warp * 1.1);
  float bundle = muscleNoise(mp * 72.0 + 5.0);
  float film = muscleNoise(mp * 110.0 + 11.0);
  float cleft = smoothstep(0.18, -0.58, strand);
  float sinew = smoothstep(0.68, 0.92, muscleNoise(vec3(mp.x * 190.0 + 9.0, mp.y * 22.0, mp.z * 190.0) + warp * 0.5));
  diffuseColor.rgb *= 1.0 + grain * 0.34 + bundle * 0.24 - film * 0.14;
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.24, 0.06, 0.08), cleft * 0.72);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.66, 0.36, 0.30), sinew * 0.38);
  muscleH = grain * 0.22 + bundle * 0.14 + 0.65 * sinew - 0.85 * cleft;
}`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
totalEmissiveRadiance *= clamp(0.65 + muscleH * 0.55, 0.25, 1.35);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
roughnessFactor = clamp(roughnessFactor - muscleH * 0.06, 0.14, 0.92);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
{
  vec3 msx = dFdx(-vViewPosition);
  vec3 msy = dFdy(-vViewPosition);
  vec3 mr1 = cross(msy, normal);
  vec3 mr2 = cross(normal, msx);
  float mdet = dot(msx, mr1);
  vec2 mdh = vec2(dFdx(muscleH), dFdy(muscleH)) * 0.0013;
  vec3 mgrad = sign(mdet) * (mdh.x * mr1 + mdh.y * mr2);
  normal = normalize(abs(mdet) * normal - mgrad);
}`)
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
#ifdef USE_CLEARCOAT
clearcoatNormal = normalize(mix(nonPerturbedNormal, normal, 0.55));
#endif`);
    };
    m.customProgramCacheKey = () => 'op2-cavity-muscle';
    this.cavityWallMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.cavityWallMaterial;
  }

  /** Wet glistening vertex-coloured material for clipped internal skeleton, organs, bowel, skull, jaw, teeth and brain. */
  private interiorMat(): THREE.Material {
    if (this.interiorMaterial) return this.interiorMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      map: typeof document === 'undefined' ? null : interiorTexture(),
      vertexColors: true,
      roughness: 0.24,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.16,
      emissive: new THREE.Color(0x180304),
      side: THREE.DoubleSide,
    });
    cookable(m);
    this.interiorMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.interiorMaterial;
  }

  /** FrontSide outer skull table ivory material paired with `skullInnerMat()` on hollow sliced craniums. */
  private interiorFrontMat(): THREE.Material {
    if (this.interiorFrontMaterial) return this.interiorFrontMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      map: typeof document === 'undefined' ? null : interiorTexture(),
      vertexColors: true,
      roughness: 0.24,
      metalness: 0,
      clearcoat: 0.9,
      clearcoatRoughness: 0.16,
      emissive: new THREE.Color(0x180304),
      side: THREE.FrontSide,
    });
    cookable(m);
    this.interiorFrontMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.interiorFrontMaterial;
  }

  /** BackSide dark wet bloody-red meningeal lining for the inside bowl of sliced craniums. */
  private skullInnerMat(): THREE.Material {
    if (this.skullInnerMaterial) return this.skullInnerMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      map: typeof document === 'undefined' ? null : skullLiningTexture(),
      color: 0x46080b,
      vertexColors: false,
      roughness: 0.22,
      metalness: 0,
      clearcoat: 0.95,
      clearcoatRoughness: 0.14,
      emissive: new THREE.Color(0x180203),
      side: THREE.BackSide,
    });
    cookable(m);
    this.skullInnerMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.skullInnerMaterial;
  }

  private interiorMaterialsFor(geo: THREE.BufferGeometry): THREE.Material | THREE.Material[] {
    return geo.userData.hasSkullLining
      ? [this.interiorMat(), this.interiorFrontMat(), this.skullInnerMat()]
      : this.interiorMat();
  }

  private wreckMaterial: THREE.Material | null = null;

  /**
   * The broken face of a machine's hull: dark burnt metal, a little oily, with nothing red in it. The cut's own vertex
   * colours (meat, fat and bone, for a body) are not read.
   */
  private wreckCap(): THREE.Material {
    if (this.wreckMaterial) return this.wreckMaterial;
    const m = new THREE.MeshStandardMaterial({ color: 0x0c0d10, roughness: 0.5, metalness: 0.85, emissive: new THREE.Color(0x120703) });
    this.wreckMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.wreckMaterial;
  }

  /**
   * A piece of a machine's broken hull (torso.ts `buildWreck`), thrown from where it sits at `p`, `q`, as `throwPiece`
   * throws a piece of a trunk: the same body, the same cap on moving pieces, a trail of sparks for blood, and nothing
   * pools under it.
   */
  throwWreck(side: CutSide, skin: THREE.Material, p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, spin: number): Half {
    const half = this.throwPiece(side, skin, p, q, v, spin, 0, this.wreckCap());
    half.scrap = true;
    half.pooled = true;
    half.emitter?.stop();
    half.emitter = this.ctx.fx.attachEmitter(half.mesh, 'sparkTrail', side.capCenter, 1.6) ?? null;
    half.ribbon = null;
    return half;
  }

  /** The cut face's material: wet red meat by vertex colour. Slabs wear it on their underside (slabs.ts). */
  get flesh(): THREE.Material {
    return this.cap();
  }

  /** Bone discs for every bone that crosses the plane. */
  private crossings(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3): BoneCrossing[] {
    const out: BoneCrossing[] = [];
    const info = rigInfo(char.rig);
    const defs = char.rig.bones;
    for (let i = 0; i < info.count; i++) {
      const kids = info.children[i]!;
      const r = (defs[i]!.hit?.radius ?? 0) * 0.34;
      if (r <= 0 || char.severed.has(defs[i]!.region)) continue;
      _v.setFromMatrixPosition(char.bones[i]!.matrixWorld);
      const a = _v2.copy(_v).sub(point).dot(normal);
      for (const k of kids) {
        _o.setFromMatrixPosition(char.bones[k]!.matrixWorld);
        const b = _d.copy(_o).sub(point).dot(normal);
        if (a > 0 === b > 0) continue;
        const t = a / (a - b);
        out.push({
          x: _v.x + (_o.x - _v.x) * t, y: _v.y + (_o.y - _v.y) * t, z: _v.z + (_o.z - _v.z) * t, radius: r,
        });
      }
    }
    return out;
  }

  /**
   * The mesh a piece is drawn as: an instanced mesh of one. An instance has a colour of its own, which is where a rigid
   * piece keeps how burnt it is and when it was made (`burnTint`): a burnt body's halves are burnt and can burn on, and
   * every cut face dries (cooked.ts).
   */
  private meshFor(side: CutSide, skin: THREE.Material, burn: number, bleedCut = true, time = this.ctx.time.elapsed): THREE.Mesh {
    const mats = (side.hasLining || side.hasCavity) ? [skin, this.cap(), this.cavityWall()] : [skin, this.cap()];
    const mesh = new THREE.InstancedMesh(side.geometry, mats, 1);
    placedPieces(mesh);
    mesh.setMatrixAt(0, IDENTITY);
    mesh.setColorAt(0, burnTint(_tint, burn, 0, time, bleedCut ? 0.25 : 0));
    return mesh;
  }

  /** Selects the interior detail tier based on camera distance, per-frame slice count, and live interior halves. */
  private chooseInteriorLod(char: CharacterInstance, point: THREE.Vector3, damage: DamageInfo, machine: boolean): InteriorLod {
    if (!SliceTuning.insides || !DevFlags.underSkin || machine || damage.vaporize || !char.bakeInteriorPose) {
      return 'flat';
    }
    const frame = this.ctx.time.frame ?? this.ctx.time.elapsed;
    if (frame !== this.sliceFrame) {
      this.sliceFrame = frame;
      this.slicesThisFrame = 0;
    }
    this.slicesThisFrame++;
    const active = this.interiorCount;
    const cam = this.ctx.render.camera;
    const dist = cam ? cam.position.distanceTo(point) : 0;
    const cfg = SliceTuning.lod;
    if (dist > cfg.farDist || this.slicesThisFrame > cfg.maxFarPerFrame || active > cfg.maxFarActive) return 'flat';
    if (dist > cfg.nearDist || this.slicesThisFrame > cfg.maxFullPerFrame || active > cfg.maxFullActive) return 'far';
    return 'full';
  }

  /**
   * Cuts `char` in two (or more) along the plane and returns the pieces. `burn` is the char on the body, 0..1: its
   * halves are as burnt, and one burnt past the soot line spills no blood.
   */
  cut(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, burn = 0, machine = MACHINES.has(char.archetype)): Half[] {
    // A katana execution's cut: many planes, a hold and a parting of its own. A plain slice (or instant chop) never comes here.
    if (damage.sliceOpts && !damage.sliceOpts.instant) {
      return this.cutKatana(char, point, normal, damage, damage.sliceOpts, burn, machine);
    }
    const { fx } = this.ctx;
    const flurry = damage.flurrySlice;
    const made = this.halves.length;
    const wantRag = !flurry && SliceTuning.ragdoll && !machine && !damage.vaporize && burn === 0 && char.rig.bones.length >= 2 && this.ragCount < SliceTuning.maxRagHalves;
    // Always bake skinIndex/skinWeight on organic slices so cutMesh can enforce BodyGroup separation & barriers
    // even when rigid (`!wantRag`), without writing skinning attributes onto the output geometry.
    const geometry = char.bakePose(false, wantRag || !machine);
    const n = _v.copy(normal).normalize().clone();
    const weld = this.weldFor(char, geometry);

    let cutPoint = point.clone();
    let lod = this.chooseInteriorLod(char, cutPoint, damage, machine);
    const organsGone = char.organsGone ?? 0;
    let region = classifySliceRegion(char, cutPoint, n);
    let spillPlan = planSliceSpill(region, organsGone, { machine, vaporize: damage.vaporize, burn });
    const started = performance.now();
    let interiorMs = 0;
    let interiorGeo: THREE.BufferGeometry | null = null;
    if (lod !== 'flat' && char.bakeInteriorPose) {
      const intBakeStart = performance.now();
      interiorGeo = char.bakeInteriorPose({
        far: lod === 'far',
        skipOrgans: spillPlan.skipOrgans,
        skipBrain: spillPlan.skipBrain,
        planePoint: cutPoint,
        planeNormal: n,
        keepSkinning: wantRag,
      });
      interiorMs += performance.now() - intBakeStart;
      if (!interiorGeo) lod = 'flat';
    }

    const cavityInfo = interiorGeo ? buildCavityOptions(char) : null;
    const liningOnly: CavityOptions = { trunkArea: Infinity, headArea: Infinity, buildLining: true, alwaysLining: true };
    const cavityOpts: CavityOptions | undefined = machine
      ? undefined
      : cavityInfo
        ? { ...cavityInfo.cavity, alwaysLining: true, interiorGeo: interiorGeo ?? undefined }
        : liningOnly;
    const useBones = !machine && !interiorGeo;
    let result = cutMesh(geometry, cutPoint, n, useBones ? this.crossings(char, cutPoint, n) : [], weld, undefined, cavityOpts, wantRag);
    if (result.above.length === 0 || result.below.length === 0) {
      // The swing plane missed the mesh. A sword kill must still cut, so move the plane onto the body.
      const hips = _o.setFromMatrixPosition(char.bones[0]!.matrixWorld).clone();
      hips.y += char.rig.height * 0.1;
      cutPoint = hips;
      const nextRegion = classifySliceRegion(char, cutPoint, n);
      const nextPlan = planSliceSpill(nextRegion, organsGone, { machine, vaporize: damage.vaporize, burn });
      if (interiorGeo) {
        interiorGeo.dispose();
        const rebakeStart = performance.now();
        interiorGeo = char.bakeInteriorPose!({
          far: lod === 'far',
          skipOrgans: nextPlan.skipOrgans,
          skipBrain: nextPlan.skipBrain,
          planePoint: cutPoint,
          planeNormal: n,
          keepSkinning: wantRag,
        });
        interiorMs += performance.now() - rebakeStart;
      }
      region = nextRegion;
      spillPlan = nextPlan;
      const retryCavity = machine ? undefined : (interiorGeo && cavityInfo ? { ...cavityInfo.cavity, alwaysLining: true, interiorGeo } : liningOnly);
      result = cutMesh(geometry, cutPoint, n, !machine && !interiorGeo ? this.crossings(char, cutPoint, n) : [], weld, undefined, retryCavity, wantRag);
    }

    let interiorAbove: (THREE.BufferGeometry | null)[] | null = null;
    let interiorBelow: (THREE.BufferGeometry | null)[] | null = null;
    let interiorTris = 0;
    if (interiorGeo && result.above.length > 0 && result.below.length > 0) {
      const intCutStart = performance.now();
      const cutInt = cutInterior(interiorGeo, cutPoint, n, result, {
        headCenter: cavityInfo?.headCenter,
        headRadius: cavityInfo?.headRadius,
        spine: cavityInfo?.cavity.spine,
      });
      interiorAbove = cutInt.above;
      interiorBelow = cutInt.below;
      interiorTris = cutInt.triangles;
      interiorMs += performance.now() - intCutStart;
    }
    interiorGeo?.dispose();

    const totalBoneWeight = wantRag ? computeBoneWeights(geometry, char.rig.bones.length) : null;
    const segments: number[] = [];
    if (result.above.length > 0 && result.below.length > 0) {
      extractCutSegmentsFromGeo(geometry, cutPoint, n, null, false, segments);
    }

    this.lastCutMs = performance.now() - started;
    this.lastInteriorCutMs = interiorMs;
    this.lastInteriorLod = lod;
    this.lastInteriorTriangles = interiorTris;
    geometry.dispose();
    if (result.above.length === 0 || result.below.length === 0) {
      if (interiorAbove) for (const g of interiorAbove) g?.dispose();
      if (interiorBelow) for (const g of interiorBelow) g?.dispose();
      return [];
    }

    // Which way the upper piece slides: downhill along the plane, or with the blade on a flat cut.
    const slide = computeSlideDir(n, damage.dir, new THREE.Vector3());
    const aboveIsUpper = result.above[0]!.origin.y >= result.below[0]!.origin.y;

    const baseSkin = char.skinMaterial;
    const bleedGroup = this.startSeamBleed(char, baseSkin, [{ point: cutPoint, normal: n }], burn, machine, damage.vaporize);
    const skin = bleedGroup?.sliceSkin ?? baseSkin;
    const baseSeed = this.spillSerial;
    const instant = !flurry && isInstantChopSlice(damage);
    const heldParting: Parting = instant
      ? { hold: 0, part: 0, slide: 0, pin: false, instant: true }
      : {
          hold: flurry ? 1e6 : SliceTuning.holdSeconds,
          part: SliceTuning.partSpeed,
          slide: SliceTuning.slideSpeed,
          pin: true,
        };
    const group = this.nextSliceGroup++;
    const aboveCount = result.above.length;
    result.above.forEach((side, i) => {
      const intGeo = interiorAbove?.[i] ?? null;
      const isUpper = aboveIsUpper && i === 0;
      this.spawn(side, skin, slide, n, 1, damage, isUpper, burn, machine, heldParting, intGeo, null).sliceGroup = group;
    });
    result.below.forEach((side, i) => {
      const intGeo = interiorBelow?.[i] ?? null;
      const isUpper = !aboveIsUpper && i === 0;
      this.spawn(side, skin, slide, n, -1, damage, isUpper, burn, machine, heldParting, intGeo, null).sliceGroup = group;
    });
    const pieces = this.halves.slice(made);
    if (bleedGroup) {
      for (const h of pieces) this.seamBleed.attachHalf(bleedGroup, h);
    }

    const snap = snapshotRig(char);
    const scale = snap.scale;
    const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
    const refM = (char.bones[HB.hips]?.matrixWorld ?? char.root.matrixWorld).elements;
    const charRight = new THREE.Vector3(refM[0]!, refM[1]!, refM[2]!);
    if (charRight.lengthSq() < 1e-6) charRight.set(1, 0, 0);
    else charRight.normalize();
    const charForward = new THREE.Vector3(refM[8]!, refM[9]!, refM[10]!);
    if (charForward.lengthSq() < 1e-6) charForward.set(0, 0, 1);
    else charForward.normalize();

    if (instant) {
      if (this.spurts && swordCut(damage)) {
        planArteries(pieces, [{ point, normal: n }], scale, b => snap.bonesWorld[b]);
        for (const h of pieces) this.startArtery(h);
      }
      // Claymore / instant-chop path: no delayed hold, no anime slide-apart, no temporary seam ribbon.
      // Launch both dynamic halves immediately on frame 0 with chunky chopping force, angular tumble,
      // arterial spray, and organ spill; hand off to full articulated ragdolls right after GoreSystem.slice
      // finishes attaching armor plates and surface blood.
      const now = this.ctx.time.elapsed;
      const fxKind = sliceFxKindOf(machine, damage.vaporize, burn);
      const cutDir = _d.copy(damage.dir);
      if (cutDir.lengthSq() < 1e-6) cutDir.set(1, 0, 0);
      else cutDir.normalize();
      const forceScale = THREE.MathUtils.clamp((damage.force || 200) / 220, 0.85, 1.95);
      const tumbleAxis = new THREE.Vector3().crossVectors(n, cutDir);
      if (tumbleAxis.lengthSq() < 1e-4) tumbleAxis.set(1, 0, 0);
      else tumbleAxis.normalize();

      let topHalf = pieces[0]!;
      for (let i = 1; i < pieces.length; i++) {
        if (pieces[i]!.side.origin.y > topHalf.side.origin.y) topHalf = pieces[i]!;
      }
      const instantCuts = [{ point: cutPoint, normal: n }];
      const upperSign = aboveIsUpper ? 1 : -1;

      for (let i = 0; i < pieces.length; i++) {
        const h = pieces[i]!;
        const sign = i < aboveCount ? 1 : -1;
        const cleavedHalf = sign === upperSign;
        if (cleavedHalf) {
          h.slide.copy(cutDir).multiplyScalar(3.8 * forceScale);
          h.slide.addScaledVector(n, sign * 2.5 * forceScale);
          h.slide.y += 1.9 * forceScale;
          const spinRate = rand(5.5, 8.2) * forceScale;
          h.spin.copy(tumbleAxis).multiplyScalar(spinRate);
          h.spin.y += rand(-1.8, 1.8);
        } else {
          h.slide.copy(cutDir).multiplyScalar(1.0 * forceScale);
          h.slide.addScaledVector(n, sign * 1.65 * forceScale);
          h.slide.y += 0.35;
          const spinRate = -rand(2.4, 4.4) * forceScale;
          h.spin.copy(tumbleAxis).multiplyScalar(spinRate);
          h.spin.y += rand(-1.2, 1.2);
        }
        h.releaseAt = 0;
        h.markSplit(now);
        const body = h.body!;
        body.setLinvel(h.slide, true);
        body.setAngvel(h.spin, true);
        h.speed = h.slide.length();

        if (wantRag && totalBoneWeight && SliceTuning.ragdoll && this.ragCount < SliceTuning.maxRagHalves) {
          const prep = prepareRagSliceFromSnapshot(
            snap,
            h.side,
            h.interior?.geometry ?? null,
            totalBoneWeight,
            cutPoint,
            n,
            h === topHalf,
            skin,
            baseSeed * 7 + i,
            cavityInfo?.headCenter,
            cavityInfo?.headRadius,
            instantCuts,
          );
          h.ragPrep = prep;
          h.anchorBone = prep?.anchorBone ?? 0;
          if (prep) h.ragAt = now + 0.025;
        }
      }

      // Immediate organ & gut spill on contact (no wait).
      if (planHasSpill(spillPlan) && SliceTuning.insides && DevFlags.underSkin && pieces.length >= 2) {
        let upper: Half | null = null;
        let lower: Half | null = null;
        let bestUp = -Infinity;
        let bestLo = -Infinity;
        for (let i = 0; i < pieces.length; i++) {
          const h = pieces[i]!;
          const dist = (h.side.origin.x - cutPoint.x) * n.x + (h.side.origin.y - cutPoint.y) * n.y + (h.side.origin.z - cutPoint.z) * n.z;
          const vol = boxVolume(h.side);
          const score = (vol * (h.ragPrep ? 6 : 1) * (h.side.hasCavity ? 3 : 1)) / (0.25 + Math.abs(dist));
          if (dist >= 0) {
            if (score > bestUp) { bestUp = score; upper = h; }
          } else if (score > bestLo) {
            bestLo = score;
            lower = h;
          }
        }
        if (!upper) upper = topHalf;
        if (!lower) lower = pieces.find(h => h !== upper) ?? topHalf;
        if (upper && lower && upper !== lower) {
          this.onSpill?.({
            injuries: char.organInjuries,
            plan: spillPlan,
            upper,
            lower,
            point: cutPoint.clone(),
            normal: n.clone(),
            slide: slide.clone(),
            charRight,
            charForward,
            scale,
            headRadius,
            burn,
            seed: this.spillSerial++,
          });
        }
      }

      // Immediate heavy blood/spark eruption on contact (no delayed seam hiss).
      if (fxKind === 'blood') this.strands.connect(pieces, instantCuts[0]!, 'chop');
      fx.sliceLinePuff?.(segments, cutDir, n, fxKind);
      fx.sliceSeamSpray?.(segments, n, fxKind, 1.35);
      const at = _o.copy(cutPoint);
      if (machine) {
        fx.sparks(at, n, 18, 0xffd080);
        fx.sparks(at, _v2.copy(n).negate(), 18, 0xffd080);
        this.ctx.audio?.play('impact_armor', { position: at, volume: 0.95, pitch: 0.78 });
      } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
        fx.embers(at, 6, 0.35);
      } else if (damage.vaporize) {
        fx.sparks(at, n, 14, 0xffb060);
        fx.sparks(at, _v2.copy(n).negate(), 14, 0xffb060);
        this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
      } else {
        this.blood.fan(at, cutDir, 1.45);
        this.blood.castOff(at, cutDir, 1.2 + Math.random() * 0.6);
        this.blood.splatterAlong(at, cutDir, 7, 8.5, 0.65);
        this.blood.spray(at, cutDir, 10, 9.5, 0.65, 0.14);
      }
      this.enforce();
      return pieces;
    }

    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const h of pieces) {
      const o = h.side.origin;
      if (o.x + h.side.min.x < minX) minX = o.x + h.side.min.x;
      if (o.y + h.side.min.y < minY) minY = o.y + h.side.min.y;
      if (o.z + h.side.min.z < minZ) minZ = o.z + h.side.min.z;
      if (o.x + h.side.max.x > maxX) maxX = o.x + h.side.max.x;
      if (o.y + h.side.max.y > maxY) maxY = o.y + h.side.max.y;
      if (o.z + h.side.max.z > maxZ) maxZ = o.z + h.side.max.z;
    }
    const center = minX <= maxX
      ? new THREE.Vector3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5)
      : cutPoint.clone();
    const bodyRadius = minX <= maxX
      ? THREE.MathUtils.clamp(Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5, 0.35 * scale, 1.15 * scale)
      : 0.55 * scale;

    const now = this.ctx.time.elapsed;
    const fxKind = sliceFxKindOf(machine, damage.vaporize, burn);
    const releaseAt = flurry ? Infinity : now + SliceTuning.holdSeconds;
    const sprayAt = flurry ? Infinity : Math.max(now, releaseAt - SliceTuning.sprayLeadSeconds);
    let nextOrgansGone = organsGone;
    const held = new HeldSlice(
      this.heldSerial++,
      now,
      center,
      bodyRadius,
      scale,
      skin,
      burn,
      machine,
      Boolean(damage.vaporize),
      fxKind,
      snap,
      totalBoneWeight,
      cavityInfo,
      headRadius,
      charRight,
      charForward,
      wantRag,
      baseSeed,
      nextOrgansGone,
      releaseAt,
      sprayAt,
      char.organInjuries,
    );
    held.arteries = !flurry && swordCut(damage);
    if (flurry) {
      held.externalHold = true;
      held.maxCuts = flurry.maxCuts;
      held.carryVelocity = flurry.carryVelocity.clone();
      held.pushRange = flurry.pushRange ?? [4, 7];
      held.tumbleRange = flurry.tumbleRange ?? [3, 8];
      held.popRange = flurry.popRange ?? [1, 2];
      held.trailSeconds = flurry.trailSeconds ?? 1.0;
      held.stumps = Infinity;
    }
    held.bleedGroup = bleedGroup;
    for (const h of pieces) held.halves.push(h);

    if (planHasSpill(spillPlan) && SliceTuning.insides && DevFlags.underSkin) {
      for (const b of spillBucketsFor(region)) held.spilledRegions.add(b);
      nextOrgansGone |= spillPlan.skipOrgans;
      if (spillPlan.skipBrain) nextOrgansGone |= 1 << Organ.brain;
      held.organsGone = nextOrgansGone;
      held.spills.push({
        plan: spillPlan,
        point: cutPoint.clone(),
        normal: n.clone(),
        slide: slide.clone(),
        seed: this.spillSerial++,
      });
    }

    // Beat 1 (t = 0): crisp cut seam ribbon + immediate line-shaped cut-puff along exact blade intersection chord.
    const seamMesh = this.makeSeamMesh(segments, n, fxKind);
    held.cuts.push({
      point: cutPoint.clone(),
      normal: n.clone(),
      dir: damage.dir.clone().normalize(),
      slide: slide.clone(),
      segments,
      seamMesh,
      region,
    });
    this.held.push(held);
    this.lastHeld = held;

    fx.sliceLinePuff?.(segments, damage.dir, n, fxKind);
    const at = _o.copy(cutPoint);
    if (machine) {
      fx.sparks(at, n, 12, 0xffd080);
      fx.sparks(at, _d.copy(n).negate(), 12, 0xffd080);
      if (damage.vaporize) this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
      this.ctx.audio?.play('impact_armor', { position: at, volume: 0.9, pitch: 0.85, pitchJitter: flurry ? 0 : undefined, unaffectedByTime: flurry ? true : undefined });
    } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
      fx.embers(at, 4, 0.3);
    } else if (damage.vaporize) {
      fx.sparks(at, n, 12, 0xffb060);
      fx.sparks(at, _d.copy(n).negate(), 12, 0xffb060);
      this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
    } else {
      // Quick directional cast-off along the blade; Beat 2 carries the big arterial spray hiss.
      this.blood.fan(at, damage.dir, 1.15);
      this.blood.castOff(at, damage.dir, 0.85 + Math.random() * 0.5);
      this.blood.splatterAlong(at, damage.dir, 5, 7, 0.55);
    }
    this.enforce();
    return pieces;
  }

  /**
   * What spills out of the cut once its two halves let go (`onSpill` at `releaseAt`: gore's `spillSlice`), on the upper and
   * lower half. Nothing when the plan spills nothing or the insides are off.
   */
  private attachSpill(
    char: CharacterInstance, plan: SliceSpillPlan, upperHalf: Half, lowerHalf: Half,
    cutPoint: THREE.Vector3, n: THREE.Vector3, slide: THREE.Vector3, burn: number,
  ): void {
    const hasSpill = plan.organs.length > 0 || plan.hangRopes > 0 || plan.spillRopes > 0 || plan.brains > 0 || plan.meatScraps > 0;
    if (!hasSpill || !SliceTuning.insides || !DevFlags.underSkin) return;
    const scale = char.rig.height / 1.85;
    const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
    const refM = (char.bones[HB.hips]?.matrixWorld ?? char.root.matrixWorld).elements;
    const charRight = new THREE.Vector3(refM[0]!, refM[1]!, refM[2]!);
    if (charRight.lengthSq() < 1e-6) charRight.set(1, 0, 0);
    else charRight.normalize();
    const charForward = new THREE.Vector3(refM[8]!, refM[9]!, refM[10]!);
    if (charForward.lengthSq() < 1e-6) charForward.set(0, 0, 1);
    else charForward.normalize();
    const pending: PendingSpill = {
      fired: false,
      event: {
        injuries: char.organInjuries,
        plan,
        upper: upperHalf,
        lower: lowerHalf,
        point: cutPoint.clone(),
        normal: n.clone(),
        slide: slide.clone(),
        charRight,
        charForward,
        scale,
        headRadius,
        burn,
        seed: this.spillSerial++,
      },
    };
    upperHalf.spill = pending;
    lowerHalf.spill = pending;
  }

  /**
   * Extends nearby freshly killed single-cut held bodies from the snappy idle `holdSeconds` (`0.22 s`) up to
   * `comboHoldSeconds` (`0.42 s`) while the player is actively swinging or queuing a katana follow-up within reach.
   */
  extendHeldSlices(origin: THREE.Vector3, radius: number): void {
    const now = this.ctx.time.elapsed;
    for (let i = 0; i < this.held.length; i++) {
      const held = this.held[i]!;
      if (held.externalHold || held.closed || held.released || held.sprayFired || held.cuts.length >= held.maxCuts) continue;
      if (held.cuts.length > 1) continue;
      const reach = radius + held.radius;
      if (origin.distanceToSquared(held.center) > reach * reach) continue;
      const target = Math.min(held.born + SliceTuning.maxHoldSeconds, held.born + SliceTuning.comboHoldSeconds);
      if (target > held.releaseAt) {
        held.releaseAt = target;
        held.sprayAt = Math.max(now + 0.02, held.releaseAt - SliceTuning.sprayLeadSeconds);
        for (const h of held.halves) {
          h.releaseAt = held.releaseAt;
          h.markSplit(held.releaseAt);
        }
      }
    }
  }

  /** Returns held, pre-spray sliced bodies within `[origin, range]` and inside the attack cone (`dot >= minDot`). */
  queryHeldSlices(origin: THREE.Vector3, dir: THREE.Vector3, range: number, minDot = 0.25): HeldSliceTarget[] {
    const now = this.ctx.time.elapsed;
    const out: (HeldSliceTarget & { dist: number })[] = [];
    for (let i = 0; i < this.held.length; i++) {
      const held = this.held[i]!;
      if (held.closed || held.released || held.sprayFired || held.cuts.length >= held.maxCuts) continue;
      if ((!held.externalHold && now >= held.sprayAt) || held.halves.length === 0) continue;
      _v.copy(held.center).sub(origin);
      const dist = _v.length();
      if (dist > range + held.radius) continue;
      if (dist > 1e-4 && dist > held.radius * 1.15) {
        if (_v.dot(dir) / dist < minDot) continue;
      }
      out.push({
        handle: held,
        center: held.center.clone(),
        radius: held.radius,
        cuts: held.cuts.length,
        maxCuts: held.maxCuts,
        dist,
      });
    }
    out.sort((a, b) => a.dist - b.dist);
    return out;
  }

  /**
   * Stacks an additional katana slash onto a held, pre-spray sliced body: incrementally splits crossed pieces,
   * preserves interior anatomy + cavity linings + skinning, fires Beat 1 cut-line puff + seam ribbon, deduplicates
   * spills, and resets the follow-up grace window (or triggers immediate Beat 2 spray when `maxCuts` is hit).
   */
  addSliceCut(handle: unknown, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo): boolean {
    if (!(handle instanceof HeldSlice)) return false;
    if (this.held.indexOf(handle) < 0) return false;
    const held = handle;
    const now = this.ctx.time.elapsed;
    if (held.closed || held.released || held.sprayFired || held.cuts.length >= held.maxCuts || (!held.externalHold && now >= held.sprayAt)) {
      return false;
    }

    const n = normal.clone();
    if (n.lengthSq() < 1e-8) return false;
    n.normalize();

    // Degenerate near-duplicate plane guard.
    const minOffset = SliceTuning.minPlaneOffset * (held.externalHold ? 0.6 : 1) * held.scale;
    for (let i = 0; i < held.cuts.length; i++) {
      const prev = held.cuts[i]!;
      const cos = Math.abs(n.dot(prev.normal));
      const offset = Math.abs(_v.copy(point).sub(prev.point).dot(prev.normal));
      if (cos >= SliceTuning.minPlaneCos && offset < minOffset) return false;
    }

    // Find live held pieces whose AABBs cross this cut plane.
    const candidates = held.halves.filter(h => h.sinking < 0 && h.body !== null && aabbCrossesPlane(h.side, point, n));
    if (candidates.length === 0) return false;

    // Extract 360-degree outer-skin intersection segments across all crossed pieces before modifying them.
    const segments: number[] = [];
    for (let i = 0; i < candidates.length; i++) {
      const h = candidates[i]!;
      extractCutSegmentsFromGeo(h.side.geometry, point, n, h.side.origin, true, segments);
    }
    if (segments.length === 0) return false;

    const started = performance.now();
    let interiorMs = 0;
    const crossings = !held.machine ? crossingsFromSnapshot(held.snap, point, n) : [];
    const slideDir = computeSlideDir(n, damage.dir, new THREE.Vector3());
    const order = candidates.slice().sort((a, b) => boxVolume(b.side) - boxVolume(a.side));
    const heldParting: Parting = {
      hold: held.externalHold ? 1e6 : Math.max(0.05, held.releaseAt - now),
      part: SliceTuning.partSpeed,
      slide: SliceTuning.slideSpeed,
      pin: true,
    };

    let splitCount = 0;
    let newPlaneIdx = -1;
    let totalPieces = held.halves.length;
    const localPoint = new THREE.Vector3();
    const localHead = new THREE.Vector3();
    const worldProbe = new THREE.Vector3();

    let maxHeldPieces = Math.max(KatanaSlice.maxPieces, 14);
    if (held.externalHold) {
      let otherLive = 0;
      for (let i = 0; i < this.halves.length; i++) {
        const hh = this.halves[i]!;
        if (hh.sinking < 0 && hh.vapor < 0 && held.halves.indexOf(hh) < 0) otherLive++;
      }
      maxHeldPieces = Math.min(SliceTuning.maxHalves, Math.max(0, SliceTuning.hardCap - otherLive));
      if (totalPieces >= maxHeldPieces) return false;
    }
    const maxSplitsThisCut = held.externalHold
      ? (totalPieces >= 16 ? 1 : totalPieces >= 8 ? 2 : 3)
      : order.length;

    for (let ci = 0; ci < order.length; ci++) {
      if (splitCount >= maxSplitsThisCut) break;
      const h = order[ci]!;
      const most = (held.externalHold && totalPieces >= 4)
        ? (totalPieces + 1 <= maxHeldPieces ? 1 : 0)
        : (totalPieces + 3 <= maxHeldPieces ? 2 : totalPieces + 1 <= maxHeldPieces ? 1 : 0);
      if (most === 0) continue;

      const ox = h.side.origin.x, oy = h.side.origin.y, oz = h.side.origin.z;
      localPoint.set(point.x - ox, point.y - oy, point.z - oz);
      const hasInterior = Boolean(h.interior);
      const localCrossings = (!held.machine && !hasInterior)
        ? crossings.map(c => ({ x: c.x - ox, y: c.y - oy, z: c.z - oz, radius: c.radius }))
        : [];

      let localCavity: CavityOptions | undefined;
      if (!held.machine) {
        if (hasInterior && held.cavityInfo) {
          const base = held.cavityInfo.cavity;
          if (held.cavityInfo.headCenter) localHead.copy(held.cavityInfo.headCenter).sub(h.side.origin);
          localCavity = {
            trunkArea: base.trunkArea,
            headArea: base.headArea,
            headCenter: held.cavityInfo.headCenter ? localHead : undefined,
            headRadius: held.cavityInfo.headRadius,
            shouldOpen: base.shouldOpen
              ? (area: number, center: THREE.Vector3) => base.shouldOpen!(area, worldProbe.copy(center).add(h.side.origin))
              : undefined,
            rimWidth: base.rimWidth,
            bevelInset: base.bevelInset,
            bevelDepth: base.bevelDepth,
            buildLining: base.buildLining,
            alwaysLining: true,
            volumes: base.volumes,
            airways: base.airways,
            spine: base.spine,
            armpits: base.armpits,
            frameOffset: h.side.origin,
            interiorGeo: h.interior?.geometry,
            interiorGeoLocal: true,
          };
        } else {
          localCavity = { trunkArea: Infinity, headArea: Infinity, buildLining: true, alwaysLining: true };
        }
      }

      const r = cutMesh(h.side.geometry, localPoint, n, localCrossings, weldTable(h.side.geometry), most, localCavity, held.wantRag);
      if (r.above.length === 0 || r.below.length === 0 || (r.loops === 0 && !h.side.hasCavity)) {
        for (const s of r.above) s.geometry.dispose();
        for (const s of r.below) s.geometry.dispose();
        if (r.above.length > 0 && r.below.length > 0 && r.loops === 0) this.refused++;
        continue;
      }

      let intAbove: (THREE.BufferGeometry | null)[] | null = null;
      let intBelow: (THREE.BufferGeometry | null)[] | null = null;
      if (h.interior) {
        const intStart = performance.now();
        const cutInt = cutInterior(h.interior.geometry, localPoint, n, r, {
          headCenter: held.cavityInfo?.headCenter ? localHead : undefined,
          headRadius: held.cavityInfo?.headRadius,
          spine: held.cavityInfo?.cavity.spine,
          frameOffset: h.side.origin,
        });
        intAbove = cutInt.above;
        intBelow = cutInt.below;
        interiorMs += performance.now() - intStart;
      }

      // Shift child origins back into world space and filter out microscopic slivers.
      const kept: { side: CutSide; sign: number; intGeo: THREE.BufferGeometry | null }[] = [];
      const slivers: { side: CutSide; intGeo: THREE.BufferGeometry | null }[] = [];
      for (let i = 0; i < r.above.length; i++) {
        const s = r.above[i]!;
        s.origin.add(h.side.origin);
        const ig = intAbove?.[i] ?? null;
        if (acrossOf(s) >= KatanaSlice.minAcross) kept.push({ side: s, sign: 1, intGeo: ig });
        else slivers.push({ side: s, intGeo: ig });
      }
      for (let i = 0; i < r.below.length; i++) {
        const s = r.below[i]!;
        s.origin.add(h.side.origin);
        const ig = intBelow?.[i] ?? null;
        if (acrossOf(s) >= KatanaSlice.minAcross) kept.push({ side: s, sign: -1, intGeo: ig });
        else slivers.push({ side: s, intGeo: ig });
      }
      if (kept.length < 2) {
        for (const k of kept) { k.side.geometry.dispose(); k.intGeo?.dispose(); }
        for (const sl of slivers) { sl.side.geometry.dispose(); sl.intGeo?.dispose(); }
        continue;
      }

      for (const sl of slivers) {
        sl.intGeo?.dispose();
        this.spit(sl.side, damage, held.burn, held.machine);
      }

      if (held.bleedGroup && held.bleedGroup.active && newPlaneIdx < 0) {
        newPlaneIdx = this.seamBleed.addPlane(held.bleedGroup, point, n);
      }
      const sliceGroup = h.sliceGroup || this.nextSliceGroup++;
      const newHalves: Half[] = [];
      for (let i = 0; i < kept.length; i++) {
        const k = kept[i]!;
        const child = this.spawn(k.side, held.skin, slideDir, n, k.sign, damage, k.sign > 0 && i === 0, held.burn, held.machine, heldParting, k.intGeo, null);
        child.sliceGroup = sliceGroup;
        newHalves.push(child);
        // Attach children BEFORE retiring replaced parent so the shared layer never empties mid-swap.
        if (held.bleedGroup && held.bleedGroup.active) {
          this.seamBleed.attachHalf(held.bleedGroup, child, newPlaneIdx);
        }
      }

      const inheritedLayer = h.bloodLayer;
      for (const nh of newHalves) if (inheritedLayer > 0) nh.setBloodLayer(inheritedLayer);
      // Retire replaced parent piece from both `this.halves` and `held.halves`.
      const hi = held.halves.indexOf(h);
      if (hi >= 0) held.halves.splice(hi, 1);
      const gi = this.halves.indexOf(h);
      if (gi >= 0) this.halves.splice(gi, 1);
      this.remove(h);

      for (const nh of newHalves) held.halves.push(nh);
      totalPieces += newHalves.length - 1;
      splitCount++;
    }

    this.lastCutMs = performance.now() - started;
    this.lastInteriorCutMs = interiorMs;
    if (splitCount === 0) return false;

    const region = classifySliceRegionFromSnapshot(held.snap, point, n);
    const seamMesh = this.makeSeamMesh(segments, n, held.fxKind);
    held.cuts.push({
      point: point.clone(),
      normal: n.clone(),
      dir: damage.dir.clone().normalize(),
      slide: slideDir,
      segments,
      seamMesh,
      region,
    });

    // Deduplicated spill planning: at most one spill per anatomical region per body.
    if (SliceTuning.insides && DevFlags.underSkin && held.fxKind === 'blood') {
      const rawPlan = planSliceSpill(region, held.organsGone, { machine: held.machine, vaporize: held.vaporize, burn: held.burn });
      const plan = dedupeSpillPlan(rawPlan, held.spilledRegions);
      if (planHasSpill(plan)) {
        for (const b of spillBucketsFor(region)) held.spilledRegions.add(b);
        held.organsGone |= plan.skipOrgans;
        if (plan.skipBrain) held.organsGone |= 1 << Organ.brain;
        held.spills.push({
          plan,
          point: point.clone(),
          normal: n.clone(),
          slide: slideDir.clone(),
          seed: this.spillSerial++,
        });
      }
    }

    // Beat 1 for follow-up slash: crisp cut-line puff along exact new chord + light blade cast-off.
    const { fx } = this.ctx;
    fx.sliceLinePuff?.(segments, damage.dir, n, held.fxKind);
    const at = _o.copy(point);
    if (held.machine) {
      fx.sparks(at, n, 8, 0xffd080);
      fx.sparks(at, _d.copy(n).negate(), 8, 0xffd080);
      this.ctx.audio?.play('impact_armor', { position: at, volume: 0.65, pitch: 0.9, pitchJitter: held.externalHold ? 0 : undefined, unaffectedByTime: held.externalHold ? true : undefined });
    } else if (held.fxKind === 'sooted') {
      fx.embers(at, 3, 0.25);
    } else if (held.vaporize) {
      fx.sparks(at, n, 8, 0xffb060);
      fx.sparks(at, _d.copy(n).negate(), 8, 0xffb060);
      this.ctx.render.lights?.flash(at, 0xffa860, 3.2, 4.5, 0.2);
    } else {
      this.blood.fan(at, damage.dir, 0.85);
      this.blood.castOff(at, damage.dir, 0.75 + Math.random() * 0.45);
      this.blood.splatterAlong(at, damage.dir, 3, 6.5, 0.5);
    }

    // Update grace window or trigger immediate Beat 2 spray when stack cap / max hold ceiling is reached.
    if (!held.externalHold) {
      if (held.cuts.length >= held.maxCuts || now + SliceTuning.multiSprayLeadSeconds >= held.born + SliceTuning.maxHoldSeconds) {
        held.sprayAt = now;
        held.releaseAt = now + SliceTuning.multiSprayLeadSeconds;
      } else {
        held.releaseAt = Math.min(held.born + SliceTuning.maxHoldSeconds, now + SliceTuning.followupGraceSeconds);
        held.sprayAt = Math.max(now + 0.02, held.releaseAt - SliceTuning.multiSprayLeadSeconds);
      }
      for (const h of held.halves) {
        h.releaseAt = held.releaseAt;
        h.markSplit(held.releaseAt);
      }
    } else {
      for (const h of held.halves) {
        h.releaseAt = 1e6;
        h.markSplit(1e9);
      }
    }
    this.enforce();
    return true;
  }

  /** Immediately fires multi-cut spray and releases an externally held sliced body (Knee Flurry). */
  releaseHeld(handle: unknown): boolean {
    if (!(handle instanceof HeldSlice)) return false;
    if (this.held.indexOf(handle) < 0) return false;
    if (handle.released) return false;
    const now = this.ctx.time.elapsed;
    if (!handle.sprayFired) this.fireHeldSpray(handle, now, true);
    this.releaseHeldSlice(handle, now);
    return true;
  }

  /** Returns the handle of the most recently created unreleased held slice, if any. */
  lastHeldSlice(): unknown | null {
    return this.lastHeld && !this.lastHeld.released && this.held.includes(this.lastHeld) ? this.lastHeld : null;
  }

  /** Returns the number of stacked cut planes on a held slice handle (0 if invalid). */
  heldSliceCuts(handle: unknown): number {
    return handle instanceof HeldSlice ? handle.cuts.length : 0;
  }

  /**
   * Beat 2: pressurized arterial blood spray along every stacked cut seam + `katana_slice_spray` hiss SFX. With a
   * `sprayStep` (a katana execution's) the lines spray one after another, each when its turn comes (`all`: the rest now);
   * the hiss once, with the first.
   */
  private fireHeldSpray(held: HeldSlice, now: number, all = false): void {
    const { fx } = this.ctx;
    const intensity = held.cuts.length > 1 ? 0.88 : 1.0;
    const first = held.sprayed === 0;
    while (held.sprayed < held.cuts.length && (all || held.sprayStep <= 0 || now >= held.sprayAt + held.sprayStep * held.sprayed - 1e-6)) {
      const c = held.cuts[held.sprayed++]!;
      fx.sliceSeamSpray?.(c.segments, c.normal, held.fxKind, intensity);
      if (held.fxKind === 'blood') {
        this.blood.spray(c.point, c.dir, held.cuts.length > 1 ? 5 : 8, 8.5, 0.5, 0.12);
      }
    }
    if (first && held.sprayed > 0 && held.fxKind === 'blood') {
      this.ctx.audio?.play('katana_slice_spray', { position: held.center, pitchJitter: 0.07 });
    }
    held.sprayFired = held.sprayed >= held.cuts.length;
  }

  /** Beat 3: dispose temporary seams, launch all stacked pieces together with distinct separation vectors, fire spills, and schedule Rag handoff. */
  private releaseHeldSlice(held: HeldSlice, now: number): void {
    held.released = true;
    this.disposeHeldSeams(held);

    const live = held.halves.filter(h => h.sinking < 0 && h.body !== null);
    if (live.length === 0) {
      held.postSprayFired = true;
      return;
    }

    if (held.carryVelocity) {
      // Knee Flurry release: every piece keeps the flying-knee velocity plus a funny outward push along its cuts
      // (4..7 m/s), random 3D tumble (3..8 rad/s), and an extra upward pop (1..2 m/s).
      const [pushLo, pushHi] = held.pushRange ?? [4, 7];
      const [tumbleLo, tumbleHi] = held.tumbleRange ?? [3, 8];
      const [popLo, popHi] = held.popRange ?? [1, 2];
      const radial = _v2;
      for (let i = 0; i < live.length; i++) {
        const h = live[i]!;
        const v = h.slide.set(0, 0, 0);
        for (let ci = 0; ci < held.cuts.length; ci++) {
          const c = held.cuts[ci]!;
          if (c.lineOnly) continue;
          const signed = (h.side.origin.x - c.point.x) * c.normal.x
            + (h.side.origin.y - c.point.y) * c.normal.y
            + (h.side.origin.z - c.point.z) * c.normal.z;
          const sign = signed >= 0 ? 1 : -1;
          const w = 1 / (1 + Math.abs(signed) * 2.5);
          v.addScaledVector(c.normal, sign * (0.65 + 0.55 * w));
        }
        if (v.lengthSq() > 1e-6) v.normalize();
        pushOut(radial, h.side.origin, held.center, 1);
        if (radial.lengthSq() > 1e-6) radial.normalize();
        v.multiplyScalar(0.55).addScaledVector(radial, 0.45);
        if (v.lengthSq() > 1e-6) v.normalize();
        else v.copy(radial);
        const pushSpeed = rand(pushLo, pushHi);
        v.multiplyScalar(pushSpeed);
        v.add(held.carryVelocity);
        v.y += rand(popLo, popHi);

        const tumbleSpeed = rand(tumbleLo, tumbleHi);
        let ax = rand(-1, 1), ay = rand(-1, 1), az = rand(-1, 1);
        let aLen = Math.hypot(ax, ay, az);
        if (aLen < 1e-4) { ax = 1; ay = 0; az = 0; aLen = 1; }
        h.spin.set((ax / aLen) * tumbleSpeed, (ay / aLen) * tumbleSpeed, (az / aLen) * tumbleSpeed);
      }
    } else if (held.cuts.length >= 2) {
      // Multi-slash (>= 2 cuts): compute coordinated distinct per-piece separation velocities across all cut planes.
      const radial = new THREE.Vector3();
      for (let i = 0; i < live.length; i++) {
        const h = live[i]!;
        const v = h.slide.set(0, 0, 0);
        for (let ci = 0; ci < held.cuts.length; ci++) {
          const c = held.cuts[ci]!;
          if (c.lineOnly) continue;
          const signed = (h.side.origin.x - c.point.x) * c.normal.x
            + (h.side.origin.y - c.point.y) * c.normal.y
            + (h.side.origin.z - c.point.z) * c.normal.z;
          const sign = signed >= 0 ? 1 : -1;
          const w = 1 / (1 + Math.abs(signed) * 2.5);
          v.addScaledVector(c.normal, sign * SliceTuning.partSpeed * (0.72 + 0.55 * w));
          if (signed >= 0) v.addScaledVector(c.slide, SliceTuning.slideSpeed * 0.42 * w);
          v.addScaledVector(c.dir, 0.28 * sign * w);
        }
        pushOut(radial, h.side.origin, held.center, 0.48);
        v.add(radial);
        const speed = v.length();
        if (speed < 0.65) {
          if (speed > 1e-4) v.multiplyScalar(0.65 / speed);
          else v.copy(radial).normalize().multiplyScalar(0.75);
        } else if (speed > KatanaSlice.maxSpeed) {
          v.multiplyScalar(KatanaSlice.maxSpeed / speed);
        }
      }
    }

    let topHalf = live[0]!;
    for (let i = 1; i < live.length; i++) {
      if (live[i]!.side.origin.y > topHalf.side.origin.y) topHalf = live[i]!;
    }

    const { R } = this.ctx.physics;
    const t = SliceTuning;
    if (this.spurts && held.arteries && held.fxKind === 'blood' && held.stumps > 0) {
      planArteries(live, held.cuts, held.scale, b => held.snap.bonesWorld[b]);
    }
    const spurts = held.stumps >= live.length ? null : new Set(live.slice().sort((a, b) => boxVolume(b.side) - boxVolume(a.side)).slice(0, held.stumps));
    if (held.carryVelocity && held.fxKind === 'blood') {
      this.ctx.fx.beginFlurryStains?.(held.center, live.length);
    }
    for (let i = 0; i < live.length; i++) {
      const h = live[i]!;
      if (held.wantRag && held.totalBoneWeight && t.ragdoll && this.ragCount < t.maxRagHalves) {
        let nearCut = held.cuts[0]!;
        let bestDist = Infinity;
        for (let ci = 0; ci < held.cuts.length; ci++) {
          const c = held.cuts[ci]!;
          if (c.lineOnly) continue;
          const d = Math.abs(
            (h.side.origin.x - c.point.x) * c.normal.x
            + (h.side.origin.y - c.point.y) * c.normal.y
            + (h.side.origin.z - c.point.z) * c.normal.z,
          );
          if (d < bestDist) {
            bestDist = d;
            nearCut = c;
          }
        }
        const prep = prepareRagSliceFromSnapshot(
          held.snap,
          h.side,
          h.interior?.geometry ?? null,
          held.totalBoneWeight,
          nearCut.point,
          nearCut.normal,
          h === topHalf,
          held.skin,
          held.baseSeed * 7 + i,
          held.cavityInfo?.headCenter,
          held.cavityInfo?.headRadius,
          held.cuts,
        );
        h.ragPrep = prep;
        h.anchorBone = prep?.anchorBone ?? 0;
      }

      const body = h.body!;
      h.releaseAt = 0;
      this.firePlateBursts(h);
      h.markSplit(now);
      if (h.still) {
        h.still = false;
        body.setBodyType(R.RigidBodyType.Dynamic, true);
      }
      if (held.carryVelocity) {
        // Rapier 3D's analytical CCD on Cuboid is rock-solid at 150 m/s whereas ConvexPolyhedron
        // can tunnel through thin walls while spinning; replace the piece's hull with its tight AABB cuboid
        // and exclude sibling CG.Ragdoll contacts at frame 0 so pieces carry full knee flight velocity.
        // Restitution 0 + low friction (Min combine rules) turns flat-concrete hits into low skids.
        const oldCol = body.collider(0);
        if (oldCol) this.ctx.physics.world.removeCollider(oldCol, true);
        const sMin = h.side.min;
        const sMax = h.side.max;
        const hx = Math.max((sMax.x - sMin.x) * 0.5, 0.03);
        const hy = Math.max((sMax.y - sMin.y) * 0.5, 0.03);
        const hz = Math.max((sMax.z - sMin.z) * 0.5, 0.03);
        const desc = R.ColliderDesc.cuboid(hx, hy, hz)
          .setTranslation((sMin.x + sMax.x) * 0.5, (sMin.y + sMax.y) * 0.5, (sMin.z + sMax.z) * 0.5)
          .setDensity(SliceTuning.density)
          .setFriction(0.18)
          .setRestitution(0.0)
          .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Gib));
        if (R.CoefficientCombineRule) {
          desc.setRestitutionCombineRule(R.CoefficientCombineRule.Min);
          desc.setFrictionCombineRule(R.CoefficientCombineRule.Min);
        }
        this.ctx.physics.world.createCollider(desc, body);
        body.enableCcd(true);
        h.ccd = true;
        body.setAngvel(h.spin, true);
        h.flurryPiece = true;
        h.flurryLanded = false;
        h.flurryPrevVy = h.slide.y;
      }
      body.setGravityScale(RagTuning.gravityScale, true);
      body.setLinvel(h.slide, true);
      h.speed = h.slide.length();
      if (held.carryVelocity && held.fxKind === 'blood' && !h.dry && h.vapor < 0) {
        const trailSecs = held.trailSeconds > 0 ? held.trailSeconds : 1.0;
        if (!h.emitter) {
          h.emitter = this.ctx.fx.attachEmitter(h.mesh, 'flurryBloodTrail', h.side.capCenter, trailSecs) ?? null;
        }
        if (this.trail && !h.ribbon) {
          body.translation(h.p);
          body.rotation(h.q);
          h.ribbon = this.trail.open(h, true);
          h.trailUntil = now + trailSecs;
          this.trail.feed(h.ribbon, h, _v.copy(h.side.capCenter).applyQuaternion(h.q).add(h.p), h.slide);
        }
      } else if (h.artery) {
        this.startArtery(h);
      } else if (!h.emitter && held.fxKind === 'blood' && !h.dry && h.vapor < 0 && (!spurts || spurts.has(h))) {
        h.emitter = this.ctx.fx.attachEmitter(h.mesh, 'stumpSpray', h.side.capCenter, 3.2) ?? null;
      } else if (!h.emitter && held.machine) {
        h.emitter = this.ctx.fx.attachEmitter(h.mesh, 'sparkTrail', h.side.capCenter, 2.2) ?? null;
      }
      if (h.ragPrep && t.ragdoll && this.ragCount < t.maxRagHalves) {
        h.ragAt = now + t.slideSeconds;
      } else {
        h.ragPrep = null;
      }
    }
    if (!held.carryVelocity) this.suppressSiblingGroup(live, 0.18);

    // Fire deduplicated spills resolving live upper/lower pieces straddling each spilled cut plane.
    // Prefer larger, cavity/rag-eligible trunk pieces near the plane so gut ropes never attach to
    // tiny severed hand/forearm islands whose center happens to sit near the waist plane.
    const highSpeedFlurry = held.carryVelocity !== null && held.carryVelocity.lengthSq() > 100;
    for (let si = 0; si < held.spills.length; si++) {
      const sp = held.spills[si]!;
      let upper: Half | null = null;
      let lower: Half | null = null;
      let bestUp = -Infinity;
      let bestLo = -Infinity;
      for (let i = 0; i < live.length; i++) {
        const h = live[i]!;
        const d = (h.side.origin.x - sp.point.x) * sp.normal.x
          + (h.side.origin.y - sp.point.y) * sp.normal.y
          + (h.side.origin.z - sp.point.z) * sp.normal.z;
        const absD = Math.abs(d);
        const dx = Math.max(0.01, h.side.max.x - h.side.min.x);
        const dy = Math.max(0.01, h.side.max.y - h.side.min.y);
        const dz = Math.max(0.01, h.side.max.z - h.side.min.z);
        const vol = dx * dy * dz;
        const score = (vol * (h.ragPrep ? 6 : 1) * (h.side.hasCavity ? 3 : 1)) / (0.25 + absD);
        if (d >= 0) {
          if (score > bestUp) { bestUp = score; upper = h; }
        } else if (score > bestLo) {
          bestLo = score;
          lower = h;
        }
      }
      if (!upper) upper = topHalf;
      if (!lower) lower = live.find(h => h !== upper) ?? topHalf;
      if (upper && lower && upper !== lower) {
        // High-speed Knee Flurry pieces (~150 m/s) stretch anchored gut ropes into multi-metre straight
        // pale rods before Verlet relaxation can settle them; keep loose chunks/guts but omit pinned ropes.
        const plan = highSpeedFlurry && sp.plan.hangRopes > 0 ? { ...sp.plan, hangRopes: 0 } : sp.plan;
        this.onSpill?.({
          injuries: held.injuries,
          plan,
          upper,
          lower,
          point: sp.point,
          normal: sp.normal,
          slide: sp.slide,
          charRight: held.charRight,
          charForward: held.charForward,
          scale: held.scale,
          headRadius: held.headRadius,
          burn: held.burn,
          seed: sp.seed,
        });
      }
    }

    // Wait for the final pieces: a follow-up cut may have replaced either side of the first.
    if (held.fxKind === 'blood' && !held.carryVelocity) {
      for (const cut of held.cuts) {
        if (!cut.lineOnly) this.strands.connect(live, cut, held.cuts.length === 1 ? 'slice' : 'stack');
      }
    }
    // A katana execution's lines have sprayed their own beat (`sprayStep`): no second pulse on them as they part.
    if (held.fxKind === 'blood' && t.postReleaseSpraySeconds > 0 && !held.closed && !live.some(h => h.artery)) {
      held.postSprayAt = now + t.postReleaseSpraySeconds * 0.5;
    } else {
      held.postSprayFired = true;
    }
  }

  /**
   * Cache the rig's UV seam welds while the borrowed body is intact. Run one unattached precut
   * to grow the shared cutting and blood-flow scratch buffers, without spawning a hit or a ragdoll.
   */
  warmCut(char: CharacterInstance, first: boolean): void {
    if (this.welds.has(char.rig)) return;
    if (!first) {
      const bind = char.bakePose(true);
      this.welds.set(char.rig, weldTable(bind));
      bind.dispose();
      return;
    }
    char.root.updateMatrixWorld(true);
    const point = new THREE.Vector3().setFromMatrixPosition(char.bones[HB.spine]!.matrixWorld);
    const job = this.newJob(char, [{ point, normal: new THREE.Vector3(0.2, 1, 0.1) }], false);
    try {
      while (!job.finished) this.stepJob(job);
      for (const piece of job.pieces) buildSliceWalkMesh(piece, job.planes);
    } finally {
      job.dispose();
    }
  }

  /** The weld table of this body's rig (one point on the surface for a UV seam's split vertices), made once a rig. */
  private weldFor(char: CharacterInstance, geometry: THREE.BufferGeometry): Int32Array {
    let weld = this.welds.get(char.rig);
    const vertCount = geometry.getAttribute('position').count;
    if (!weld || weld.length !== vertCount) {
      const bindGeo = char.bakePose(true);
      if (bindGeo && bindGeo !== geometry && bindGeo.getAttribute('position').count === vertCount) {
        weld = weldTable(bindGeo);
        bindGeo.dispose();
      } else {
        weld = weldTable(geometry);
      }
      this.welds.set(char.rig, weld);
    }
    return weld;
  }

  private spawn(
    side: CutSide, skin: THREE.Material, slide: THREE.Vector3, n: THREE.Vector3, sign: number,
    damage: DamageInfo, upper: boolean, char = 0, machine = false,
    parting: Parting | null = null,
    interiorGeo: THREE.BufferGeometry | null = null,
    ragPrep: RagSlicePrep | null = null,
  ): Half {
    const { R, world } = this.ctx.physics;
    const useLining = !machine && Boolean(side.hasLining || side.hasCavity);
    const instant = parting?.instant === true;
    const hold = instant ? 0 : parting ? parting.hold : SliceTuning.holdSeconds;
    const still = !instant && (parting?.pin === true || hold > SliceTuning.holdSeconds + 1e-6);
    const now = this.ctx.time.elapsed;
    const splitAt = hold > 0 ? now + hold : now;
    // A half is placed unturned at its origin, so the cut lies through its cap's centre along `n` in its own frame too.
    // A piece with no seam burns from a plane far off its body: no edge glows, it still burns away.
    // Energy-blade halves pass `this.cap()` (no cutBleedable hook) so they char with zero blood.
    const burn = damage.vaporize ? sear(skin, machine ? this.wreckCap() : this.cap(), n, parting?.seam === false ? side.capCenter.clone().addScaledVector(n, -50) : side.capCenter, useLining ? this.cavityWall() : undefined) : null;
    const mesh = burn ? new THREE.Mesh(side.geometry, burn.materials) : machine ? new THREE.Mesh(side.geometry, [skin, this.wreckCap()]) : this.meshFor(side, skin, char, true, splitAt);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const nudge = instant ? sign * 0.032 : 0;
    const ox = side.origin.x + n.x * nudge;
    const oy = side.origin.y + n.y * nudge;
    const oz = side.origin.z + n.z * nudge;
    mesh.position.set(ox, oy, oz);
    side.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), side.max.length());
    mesh.userData.detachedFrame = this.ctx.time.frame;
    this.ctx.render.scene.add(mesh);

    // Held pieces stay kinematic (zero drift) until Beat 3 release so cut seams sit flush and follow-up slashes align cleanly.
    const body = world.createRigidBody(
      (still ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.dynamic())
        .setTranslation(ox, oy, oz)
        .setGravityScale(still ? 0 : instant ? RagTuning.gravityScale : SliceTuning.holdGravity * RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    );
    const collider = hullOrCuboid(R, side);
    world.createCollider(
      collider
        .setDensity(SliceTuning.density)
        .setFriction(0.7)
        .setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll)),
      body,
    );
    const half = new Half(mesh, side);
    half.born = now;
    half.cutFace = !burn && !machine;
    half.pullsFilm = half.cutFace && !still && !damage.flurrySlice && char < FireTuning.sootFrom &&
      (isKatanaSource(damage.source) || isClaymoreSource(damage.source));
    half.splitAt = splitAt;
    half.body = body;
    half.ccd = true;
    half.burn = burn ? 0 : char;
    half.scrap = machine;
    half.still = still;
    half.releaseAt = instant ? 0 : now + hold;
    half.ragPrep = ragPrep;
    half.anchorBone = ragPrep?.anchorBone ?? 0;
    if (interiorGeo && !burn && !machine) {
      const im = new THREE.InstancedMesh(interiorGeo, this.interiorMaterialsFor(interiorGeo), 1);
      im.setMatrixAt(0, IDENTITY);
      im.setColorAt(0, burnTint(_tint, half.burn, 0, half.born));
      im.castShadow = false;
      im.receiveShadow = true;
      im.frustumCulled = false;
      mesh.add(im);
      half.interior = im;
    } else if (interiorGeo) {
      interiorGeo.dispose();
    }
    if (upper) half.slide.copy(slide).multiplyScalar(parting ? parting.slide : SliceTuning.slideSpeed);
    half.slide.addScaledVector(n, sign * (parting ? parting.part : SliceTuning.partSpeed));
    half.slide.addScaledVector(damage.dir, 0.4);
    if (burn) {
      half.sear = burn;
      half.vapor = this.ctx.time.elapsed;
      half.vaporFor = rand(SliceTuning.vapor.seconds[0], SliceTuning.vapor.seconds[1]);
      // It burns away before it would bleed or pool.
      half.pooled = true;
    } else if (machine) {
      half.pooled = true;
      if (!still) half.emitter = this.ctx.fx.attachEmitter(mesh, 'sparkTrail', side.capCenter, 2.2) ?? null;
    } else if (half.dry) half.pooled = true;
    else if (!still) half.emitter = this.ctx.fx.attachEmitter(mesh, 'stumpSpray', side.capCenter, 3.5) ?? null;
    this.halves.push(half);
    return half;
  }

  // -------------------------------------------------------------------------------------------
  // Katana executions: many planes, prepared ahead, a hold and a parting (gore/katana.ts)
  // -------------------------------------------------------------------------------------------

  private readonly jobs: CutJob[] = [];

  /** Re-cuts refused because they would have left a piece open (`split`). For checks. */
  refused = 0;

  /** Precuts waiting for their slice. For checks. */
  get precuts(): number {
    return this.jobs.length + this.peelJobs.length;
  }

  /**
   * Starts working out a cut of `char` on `planes` (the kill's own first) from his pose now. Each frame after this does
   * one plane (`stepJobs`); the slice that comes for him takes what is done if he has not moved, and finishes the rest.
   */
  precut(char: CharacterInstance, planes: readonly CutPlane[], machine = MACHINES.has(char.archetype), opts?: DamageInfo['sliceOpts'], vaporize = false): void {
    this.dropJob(char);
    // So is a cleave (gore/cleave.ts).
    if (opts?.cleave && planes.length > 0) {
      if (!machine) this.cleaveJob = this.newCleave(char, planes[0]!, vaporize);
      return;
    }
    // A peel is its own cut (`PeelBuild`): the kill's plane and the hinge, not the planes one after another.
    if (opts?.hinge && planes.length > 0) {
      this.precutPeel(char, planes[0]!, opts, machine, !vaporize);
      return;
    }
    while (this.jobs.length >= KatanaSlice.maxJobs) this.jobs.shift()!.dispose();
    const own = planes.slice(0, 1 + KatanaSlice.maxMore);
    const job = this.newJob(char, own, machine, opts?.reveal === true, vaporize, opts?.spray !== undefined && own.length > 1);
    if (own.length > 1 && !machine && !vaporize) {
      job.surfaces = new Map();
      if (job.segments) job.ribbons = [];
    }
    job.born = this.ctx.time.elapsed;
    this.jobs.push(job);
  }

  /** His precut goes: he has been given back to the pool, burnt away or cut up some other way. */
  dropJob(char: CharacterInstance): void {
    if (this.cleaveJob?.char === char) {
      this.cleaveJob.dispose();
      this.cleaveJob = null;
    }
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      if (this.jobs[i]!.char !== char) continue;
      this.jobs[i]!.dispose();
      this.jobs.splice(i, 1);
    }
    for (let i = this.peelJobs.length - 1; i >= 0; i--) {
      if (this.peelJobs[i]!.char !== char) continue;
      this.peelJobs[i]!.dispose();
      this.peelJobs.splice(i, 1);
    }
  }

  /** One plane a frame for every precut, and none kept for a body that has gone or was never sliced. */
  private stepJobs(now: number): void {
    const c = this.cleaveJob;
    if (c) {
      if (!c.char.root.parent || epochOf(c.char) !== c.epoch || now - c.born > KatanaSlice.jobSeconds) {
        c.dispose();
        this.cleaveJob = null;
      } else if (now > c.born && !c.finished) {
        c.step();
        if (c.finished) this.warmCleave(c);
      }
    }
    for (let i = this.jobs.length - 1; i >= 0; i--) {
      const job = this.jobs[i]!;
      if (!job.char.root.parent || epochOf(job.char) !== job.epoch || now - job.born > KatanaSlice.jobSeconds) {
        job.dispose();
        this.jobs.splice(i, 1);
        continue;
      }
      // Not on the frame it was made: that frame has his body's bake (`newJob`); so a precut spreads over the bake, his body's
      // cut and his insides' on three frames.
      if (!job.finished && now > job.born) this.stepJob(job);
      else if (job.finished && !job.failed && job.surfaces && job.surfaces.size < job.pieces.length) {
        // Use up to three spare frames after the last plane. A late precut builds any remaining pieces at impact.
        const end = Math.min(job.pieces.length, job.surfaces.size + Math.ceil(job.pieces.length / 3));
        for (let j = job.surfaces.size; j < end; j++) {
          const side = job.pieces[j]!;
          job.surfaces.set(side, acrossOf(side) >= KatanaSlice.minAcross ? buildSliceWalkMesh(side, job.planes) : null);
        }
      }
      if (job.finished && !job.failed && job.ribbons && job.segments && job.ribbons.length < job.segments.length) {
        const j = job.ribbons.length;
        job.ribbons.push(this.seamGeometry(job.segments[j]!, job.planes[j]!.normal.clone().normalize(), 'blood'));
      }
    }
    for (let i = this.peelJobs.length - 1; i >= 0; i--) {
      const job = this.peelJobs[i]!;
      if (!job.char.root.parent || epochOf(job.char) !== job.epoch || now - job.born > KatanaSlice.jobSeconds) {
        job.dispose();
        this.peelJobs.splice(i, 1);
        continue;
      }
      job.step();
    }
  }

  /**
   * A one-plane katana cut's real insides, as a plain slice has them (`cut`): not on a machine, with the energy blade, or
   * with the insides off. What spills when the halves part, and what is not drawn inside him because of it; revealed,
   * `revealCut` throws the organs instead, so his default spill is not planned (one set of organs).
   */
  private katanaInsides(char: CharacterInstance, plane: CutPlane, machine: boolean, reveal: boolean, vaporize: boolean): CutJob['insides'] {
    if (machine || vaporize || !SliceTuning.insides || !DevFlags.underSkin || !char.bakeInteriorPose) return null;
    const organsGone = char.organsGone ?? 0;
    const plan = reveal
      ? planSliceSpill('none', organsGone)
      : planSliceSpill(classifySliceRegion(char, plane.point, plane.normal), organsGone);
    return {
      plan,
      skipOrgans: reveal ? revealedOrgans(organsGone) : plan.skipOrgans,
      skipBrain: plan.skipBrain,
      cavity: buildCavityOptions(char),
    };
  }

  /**
   * The body as it stands now, baked, with the bones crossing each plane and where every bone is. `reveal`: his ribs cut
   * through on the first plane too (bone discs), as a revealed kill's cut has them, whether precut or fresh.
   */
  private newJob(char: CharacterInstance, planes: readonly CutPlane[], machine: boolean, reveal = false, vaporize = false, held = false): CutJob {
    const geometry = char.bakePose(false, !machine);
    const weld = this.weldFor(char, geometry);
    const own = planes.map(p => ({ point: p.point.clone(), normal: p.normal.clone().normalize() }));
    const many = held && own.length > 1;
    const job0 = own.length === 1 || many ? this.katanaInsides(char, own[0]!, machine, reveal && !many, vaporize) : null;
    // With his real insides, his bones are drawn cut: no bone discs on that plane.
    const crossings = own.map(p => (machine || job0 ? [] : this.crossings(char, p.point, p.normal)));
    const job = new CutJob(char, own, geometry, weld, crossings, poseOf(char), machine, epochOf(char));
    job.insides = job0;
    if (many) {
      // Held as the multi-slash holds (`sliceOpts.spray`): each plane's line for its seam, and with his insides what spills
      // from each plane, one region once (as stacked slashes spill), none of it drawn inside him too.
      job.segments = [];
      if (job0) {
        const spilled = new Set<SpillBucket>();
        let gone = char.organsGone ?? 0;
        let skip = 0;
        let brain = false;
        own.forEach((p, i) => {
          const region = classifySliceRegion(char, p.point, p.normal);
          const plan = dedupeSpillPlan(planSliceSpill(region, gone), spilled);
          if (!planHasSpill(plan)) return;
          for (const b of spillBucketsFor(region)) spilled.add(b);
          gone |= plan.skipOrgans;
          skip |= plan.skipOrgans;
          if (plan.skipBrain) { brain = true; gone |= 1 << Organ.brain; }
          job.spills.push({ plan, plane: i });
        });
        job0.skipOrgans = skip;
        job0.skipBrain = brain;
      }
    }
    if (reveal && !machine && !job0 && own.length > 0) {
      ribCrossings(char, own[0]!.point, own[0]!.normal, crossings[0]!);
      job.ribs = true;
    }
    return job;
  }

  /** One plane of a job: the first cuts the baked body, each next one every piece so far. */
  private stepJob(job: CutJob): void {
    const plane = job.planes[job.done]!;
    const liningOpts: CavityOptions | undefined = job.machine
      ? undefined
      : { trunkArea: Infinity, headArea: Infinity, buildLining: true, alwaysLining: true };
    if (job.done === 0 && job.outer) {
      // The second step of a cut with his insides: his posed insides cut on the same plane, each half's in its own frame.
      const result = job.outer;
      const ins = job.insides!;
      job.outer = null;
      // Many planes: every bone any of them crosses is kept.
      const many = job.planes.length > 1;
      const interior = job.char.bakeInteriorPose!({
        skipOrgans: ins.skipOrgans, skipBrain: ins.skipBrain,
        planePoint: plane.point, planeNormal: plane.normal, planes: many ? job.planes : undefined,
      });
      if (interior) {
        const cut = cutInterior(interior, plane.point, plane.normal, result, {
          headCenter: ins.cavity.headCenter,
          headRadius: ins.cavity.headRadius,
          spine: ins.cavity.cavity.spine,
        });
        job.intAbove = cut.above;
        job.intBelow = cut.below;
        interior.dispose();
      }
      job.done = 1;
      job.first = result;
      job.pieces = [...result.above, ...result.below];
      if (many) {
        // Each piece's insides go with it through the next planes (`splitInsides`).
        job.ints = job.pieces.map((_, i) => (i < result.above.length ? job.intAbove?.[i] : job.intBelow?.[i - result.above.length]) ?? null);
        job.intAbove = job.intBelow = null;
      }
      return;
    }
    if (job.done === 0) {
      const geometry = job.geometry!;
      const ins = job.insides;
      // A held many-plane cut: each plane's line on his skin as he stands, before the body is cut.
      if (job.segments && job.segments.length === 0) {
        for (const p of job.planes) {
          const segs: number[] = [];
          extractCutSegmentsFromGeo(geometry, p.point, p.normal, null, false, segs);
          job.segments.push(segs);
        }
      }
      // With his insides, his cavity options as dev's slice gives them (`alwaysLining`: dev's cut-muscle lining on every piece).
      const jobCavity: CavityOptions | undefined = ins?.cavity.cavity ? { ...ins.cavity.cavity, alwaysLining: true } : liningOpts;
      let result = cutMesh(geometry, plane.point, plane.normal, job.crossings[0], job.weld, undefined, jobCavity);
      if (result.above.length === 0 || result.below.length === 0) {
        // As a plain slice: a kill must cut, so a plane that missed him is moved onto his body (flat, as before).
        for (const s of [...result.above, ...result.below]) s.geometry.dispose();
        job.insides = null;
        const hips = _o.setFromMatrixPosition(job.char.bones[0]!.matrixWorld).clone();
        hips.y += job.char.rig.height * 0.1;
        (plane.point as THREE.Vector3).copy(hips);
        result = cutMesh(geometry, hips, plane.normal, job.machine ? [] : this.crossings(job.char, hips, plane.normal), job.weld, undefined, liningOpts);
      }
      geometry.dispose();
      job.geometry = null;
      if (result.above.length === 0 || result.below.length === 0) {
        job.done = 1;
        for (const s of [...result.above, ...result.below]) s.geometry.dispose();
        job.failed = true;
        return;
      }
      if (job.insides) {
        // His insides on the next step (the same frame when the slice finishes the job at once).
        job.outer = result;
        return;
      }
      job.done = 1;
      job.first = result;
      job.pieces = [...result.above, ...result.below];
      return;
    }
    if (job.ints) this.splitInsides(job, plane);
    else job.pieces = this.split(job.pieces, plane, job.crossings[job.done]!, liningOpts);
    job.done++;
  }

  /**
   * `split` for a many-plane cut with his insides: each piece and its insides cut together, as a slash stacked on a held
   * body cuts them (`addSliceCut`): open cavities where his insides show, the cut-muscle lining everywhere else.
   */
  private splitInsides(job: CutJob, plane: CutPlane): void {
    const ins = job.insides!;
    const ints = job.ints!;
    const base = ins.cavity.cavity;
    const order = job.pieces.map((_, i) => i).sort((a, b) => boxVolume(job.pieces[b]!) - boxVolume(job.pieces[a]!));
    const outP: CutSide[] = [];
    const outI: (THREE.BufferGeometry | null)[] = [];
    let count = job.pieces.length;
    const p = new THREE.Vector3();
    const head = new THREE.Vector3();
    const probe = new THREE.Vector3();
    for (const idx of order) {
      const side = job.pieces[idx]!;
      const int = ints[idx] ?? null;
      const most = count + 3 <= KatanaSlice.maxPieces ? 2 : count + 1 <= KatanaSlice.maxPieces ? 1 : 0;
      if (most === 0) {
        outP.push(side);
        outI.push(int);
        continue;
      }
      p.copy(plane.point).sub(side.origin);
      if (ins.cavity.headCenter) head.copy(ins.cavity.headCenter).sub(side.origin);
      const origin = side.origin;
      const cavity: CavityOptions = int
        ? {
          trunkArea: base.trunkArea,
          headArea: base.headArea,
          headCenter: ins.cavity.headCenter ? head : undefined,
          headRadius: ins.cavity.headRadius,
          shouldOpen: base.shouldOpen ? (area: number, center: THREE.Vector3) => base.shouldOpen!(area, probe.copy(center).add(origin)) : undefined,
          rimWidth: base.rimWidth,
          bevelInset: base.bevelInset,
          bevelDepth: base.bevelDepth,
          buildLining: base.buildLining,
          alwaysLining: true,
          volumes: base.volumes,
          airways: base.airways,
          spine: base.spine,
          armpits: base.armpits,
          frameOffset: origin,
          interiorGeo: int,
          interiorGeoLocal: true,
        }
        : { trunkArea: Infinity, headArea: Infinity, buildLining: true, alwaysLining: true };
      const r = cutMesh(side.geometry, p, plane.normal, [], weldTable(side.geometry), most, cavity);
      if (r.above.length === 0 || r.below.length === 0 || (r.loops === 0 && !side.hasCavity)) {
        if (r.above.length > 0 && r.below.length > 0) this.refused++;
        for (const sd of r.above) sd.geometry.dispose();
        for (const sd of r.below) sd.geometry.dispose();
        outP.push(side);
        outI.push(int);
        continue;
      }
      const cut = int
        ? cutInterior(int, p, plane.normal, r, {
          headCenter: ins.cavity.headCenter ? head : undefined,
          headRadius: ins.cavity.headRadius,
          spine: base.spine,
          frameOffset: origin,
        })
        : null;
      r.above.forEach((sd, i) => { sd.origin.add(origin); outP.push(sd); outI.push(cut?.above[i] ?? null); });
      r.below.forEach((sd, i) => { sd.origin.add(origin); outP.push(sd); outI.push(cut?.below[i] ?? null); });
      count += r.above.length + r.below.length - 1;
      side.geometry.dispose();
      int?.dispose();
    }
    job.pieces = outP;
    job.ints = outI;
  }

  /**
   * Cuts every piece by the plane, in each piece's own frame, the biggest first. A piece the plane misses stays as it is.
   * No more than `KatanaSlice.maxPieces` come out of it: a piece cut when that is near keeps each side whole (islands
   * ride with it), and past it the rest are left uncut.
   */
  private split(pieces: CutSide[], plane: CutPlane, crossings: readonly BoneCrossing[], liningOpts?: CavityOptions): CutSide[] {
    const order = pieces.slice().sort((a, b) => boxVolume(b) - boxVolume(a));
    const out: CutSide[] = [];
    let count = pieces.length;
    const p = _d;
    for (const side of order) {
      p.copy(plane.point).sub(side.origin);
      // Bone crossing the plane, in the piece's frame: the cut only draws a disc that lies inside one of its loops.
      const local = crossings.map(c => ({ x: c.x - side.origin.x, y: c.y - side.origin.y, z: c.z - side.origin.z, radius: c.radius }));
      const most = count + 3 <= KatanaSlice.maxPieces ? 2 : count + 1 <= KatanaSlice.maxPieces ? 1 : 0;
      if (most === 0) {
        out.push(side);
        continue;
      }
      // A piece cut before has its cut face as its own vertices: welded by position, it is one piece with its skin, and
      // only what really is apart (a hand) comes off as its own.
      const r = cutMesh(side.geometry, p, plane.normal, local, weldTable(side.geometry), most, liningOpts);
      // The cut cannot always close a face that runs across two or more old cut faces: its outline is found as no loop at
      // all, and the new face is left open. Such a piece is kept whole for this plane instead.
      if (r.above.length > 0 && r.below.length > 0 && r.loops === 0) {
        for (const s of r.above) s.geometry.dispose();
        for (const s of r.below) s.geometry.dispose();
        this.refused++;
        out.push(side);
        continue;
      }
      if (r.above.length === 0 || r.below.length === 0) {
        for (const s of r.above) s.geometry.dispose();
        for (const s of r.below) s.geometry.dispose();
        out.push(side);
        continue;
      }
      for (const s of r.above) s.origin.add(side.origin);
      for (const s of r.below) s.origin.add(side.origin);
      out.push(...r.above, ...r.below);
      count += r.above.length + r.below.length - 1;
      side.geometry.dispose();
    }
    return out;
  }

  /** The precut for `char` if it is the cut asked for and he has not moved since; it is taken off the list either way. */
  private takeJob(char: CharacterInstance, planes: readonly CutPlane[], reveal = false, insides = false): CutJob | null {
    const i = this.jobs.findIndex(j => j.char === char);
    if (i < 0) return null;
    const job = this.jobs[i]!;
    this.jobs.splice(i, 1);
    if (job.failed || job.epoch !== epochOf(char) || !samePlanes(job.planes, planes) || poseMoved(char, job.pose) > KatanaSlice.poseSlack
      || job.ribs !== (reveal && !job.machine && !insides) || (job.insides !== null) !== insides) {
      job.dispose();
      return null;
    }
    return job;
  }

  /** How the last katana slice was made, for checks: 'precut' when a precut was taken, 'fresh' when it was cut then. */
  lastKatana: 'precut' | 'fresh' | '' = '';

  /**
   * A katana execution's slice: the kill's plane and `opts.more` after it, from a precut if one is ready for him; held
   * `opts.hold` seconds, then the pieces part. One plane parts as a plain slice does at the speeds given; several let go
   * one after another, each pushed out from the middle of his trunk.
   */
  private cutKatana(
    char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, opts: NonNullable<DamageInfo['sliceOpts']>,
    burn: number, machine: boolean,
  ): Half[] {
    const { fx } = this.ctx;
    this.lastPeel = null;
    if (opts.cleave && !machine) {
      const cleaved = this.cutCleave(char, point, normal, damage, burn);
      if (cleaved) return cleaved;
    }
    if (opts.hinge) {
      const peeled = this.cutPeel(char, point, normal, damage, opts, burn, machine);
      if (peeled) return peeled;
    }
    const made = this.halves.length;
    const planes: CutPlane[] = [{ point, normal: normal.clone().normalize() }];
    for (const m of (opts.more ?? []).slice(0, KatanaSlice.maxMore)) planes.push({ point: m.point, normal: m.normal.clone().normalize() });
    const parting: Parting = {
      hold: THREE.MathUtils.clamp(opts.hold ?? SliceTuning.holdSeconds, 0, KatanaSlice.holdMax),
      part: Math.min(opts.part ?? SliceTuning.partSpeed, KatanaSlice.maxSpeed),
      slide: Math.min(opts.slide ?? SliceTuning.slideSpeed, KatanaSlice.maxSpeed),
    };
    // Many planes held as the multi-slash holds (`opts.spray`): his insides through every plane.
    const held = planes.length > 1 && opts.spray !== undefined;
    const insides = (planes.length === 1 || held) && this.katanaInsides(char, planes[0]!, machine, opts.reveal === true && !held, damage.vaporize === true) !== null;
    let job = this.takeJob(char, planes, opts.reveal === true && !held, insides);
    this.lastKatana = job ? 'precut' : 'fresh';
    const started = performance.now();
    // Revealed: his ribs cut through on the kill's plane, a precut's as a fresh one's (bone discs only without his insides).
    if (!job) job = this.newJob(char, planes, machine, opts.reveal === true, damage.vaporize === true, held);
    while (!job.finished) this.stepJob(job);
    this.lastCutMs = performance.now() - started;
    if (job.failed || !job.first) {
      job.dispose();
      return [];
    }
    const n = job.planes[0]!.normal;
    const at = job.planes[0]!.point;
    const baseSkin = char.skinMaterial;
    const bleedGroup = this.startSeamBleed(char, baseSkin, job.planes, burn, machine, damage.vaporize);
    const skin = bleedGroup?.sliceSkin ?? baseSkin;

    if (job.planes.length === 1) {
      // One plane: the plain slice's two halves, its upper one sliding off, at the speeds asked for.
      const result = job.first;
      const slide = _v2.set(0, -1, 0).addScaledVector(n, n.y);
      if (slide.lengthSq() < 0.02) slide.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
      if (slide.lengthSq() < 1e-4) slide.set(1, 0, 0);
      slide.normalize();
      const aboveIsUpper = result.above[0]!.origin.y >= result.below[0]!.origin.y;
      // Revealed: the skin's lip along both edges turned out.
      if (opts.reveal && !machine) {
        flareCut(result.above[0]!);
        flareCut(result.below[0]!);
      }
      // His insides go with each half (`spawn` takes them over); no rag handoff here: the scene's hold and parting stand.
      if (job.insides) {
        result.above.forEach((side, i) => { if (job.intAbove?.[i]) lineCavity(side); });
        result.below.forEach((side, i) => { if (job.intBelow?.[i]) lineCavity(side); });
      }
      const group = this.nextSliceGroup++;
      const aboveStart = this.halves.length;
      result.above.forEach((side, i) => {
        this.spawn(side, skin, slide, n, 1, damage, aboveIsUpper && i === 0, burn, machine, parting, job.intAbove?.[i] ?? null, null).sliceGroup = group;
      });
      const belowStart = this.halves.length;
      result.below.forEach((side, i) => {
        this.spawn(side, skin, slide, n, -1, damage, !aboveIsUpper && i === 0, burn, machine, parting, job.intBelow?.[i] ?? null, null).sliceGroup = group;
      });
      if (parting.hold <= SliceTuning.holdSeconds + 1e-6) {
        this.suppressSiblingGroup(this.halves.slice(aboveStart), parting.hold + 0.18);
      }
      job.intAbove = job.intBelow = null;
      // What spills when they part (`onSpill`): not when revealed (`revealCut` throws his organs), nor off a burnt body.
      if (job.insides && !opts.reveal && !damage.vaporize && burn < FireTuning.sootFrom) {
        this.attachSpill(char, job.insides.plan, this.halves[aboveIsUpper ? aboveStart : belowStart]!, this.halves[aboveIsUpper ? belowStart : aboveStart]!, at, n, slide, burn);
      }
      // The speeds asked for are the speeds it gets along their lines: the blade's own carry (`spawn` adds 0.4 of
      // `damage.dir`) keeps only what lies across both, and gives way first to the 2.5 m/s ceiling.
      const carry = _d.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
      carry.addScaledVector(slide, -carry.dot(slide)).multiplyScalar(0.4);
      for (let i = made; i < this.halves.length; i++) {
        const v = this.halves[i]!.slide;
        v.addScaledVector(damage.dir, -0.4);
        const room = KatanaSlice.maxSpeed * KatanaSlice.maxSpeed - v.lengthSq();
        if (room > 0) v.addScaledVector(carry, Math.min(1, Math.sqrt(room) / Math.max(carry.length(), 1e-6)));
        v.clampLength(0, KatanaSlice.maxSpeed);
      }
    } else if (held) {
      this.holdKatana(char, job, damage, opts.spray!, parting, burn, machine, bleedGroup);
    } else {
      // Several: what is too small to keep goes as blood; the rest let go from the top down over `letGo`, each pushed out
      // from the middle of his trunk. He comes apart; he does not burst.
      const kept: CutSide[] = [];
      // Room under the halves' hard cap, burning pieces counted: the oldest steady pieces go first, and what still does not
      // fit goes as blood, as a sliver does.
      const room = this.makeRoom(Math.min(KatanaSlice.maxPieces, job.pieces.length));
      for (const side of job.pieces) {
        if (acrossOf(side) >= KatanaSlice.minAcross && kept.length < room) kept.push(side);
        else this.spit(side, damage, burn, machine);
      }
      job.pieces = [];
      const pinned: Parting = { ...parting, pin: true };
      kept.sort((a, b) => b.origin.y - a.origin.y);
      const middle = trunkMiddle(char, _o);
      const now = this.ctx.time.elapsed;
      const group = this.nextSliceGroup++;
      kept.forEach((side, i) => {
        const half = this.spawn(side, skin, _v2.set(0, 0, 0), side.capNormal, 1, damage, false, burn, machine, pinned);
        half.sliceGroup = group;
        half.releaseAt = now + parting.hold + (kept.length > 1 ? (KatanaSlice.letGo * i) / (kept.length - 1) : 0);
        half.markSplit(half.releaseAt);
        pushOut(half.slide, side.origin, middle, rand(KatanaSlice.push[0], KatanaSlice.push[1]));
      });
    }

    // What the blade leaves where it went through him: the plain slice's at the first plane, and less at each next one.
    // Held, the lines' own spray is all of it (`fireHeldSpray`).
    for (let i = 0; i < (held ? 0 : job.planes.length); i++) {
      const p = job.planes[i]!;
      const first = i === 0;
      if (machine) {
        fx.sparks(p.point, p.normal, first ? 14 : 6, 0xffd080);
        fx.sparks(p.point, _d.copy(p.normal).negate(), first ? 14 : 6, 0xffd080);
      } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
        fx.embers(p.point, first ? 4 : 2, 0.3);
      } else if (damage.vaporize) {
        fx.sparks(p.point, p.normal, first ? 14 : 6, 0xffb060);
        fx.sparks(p.point, _d.copy(p.normal).negate(), first ? 14 : 6, 0xffb060);
      } else if (first) {
        fx.bloodJet(p.point, _d.copy(damage.dir), 0.5);
        this.blood.fan(p.point, damage.dir, 1.25);
        this.blood.castOff(p.point, damage.dir, 0.9 + Math.random() * 0.6);
        this.blood.splatterAlong(p.point, damage.dir, 5, 7, 0.6);
        this.blood.spray(p.point, damage.dir, 10, 9, 0.5, 0.12);
      } else {
        fx.bloodJet(p.point, _d.copy(damage.dir), 0.3);
        this.blood.spray(p.point, damage.dir, 5, 7, 0.5, 0.1);
      }
    }
    if (!held && (machine || damage.vaporize)) this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
    if (machine) this.ctx.audio?.play('impact_armor', { position: at, volume: 0.9, pitch: 0.85 });
    // The new pieces as made: the cap below may take older ones out of the list, which moves the new ones' places in it.
    const made2 = this.halves.slice(made);
    this.enforce();
    const kept2 = made2.filter(h => this.halves.includes(h));
    if (!held && sliceFxKindOf(machine, damage.vaporize, burn) === 'blood') {
      for (const plane of job.planes) this.strands.connect(kept2, plane, job.planes.length === 1 ? 'slice' : 'stack');
    }
    if (this.spurts && !held && swordCut(damage)) {
      planArteries(kept2, job.planes, char.rig.height / 1.85, b => char.bones[b]?.matrixWorld);
    }
    if (bleedGroup) {
      for (const h of kept2) this.seamBleed.attachHalf(bleedGroup, h, -1, job.surfaces?.get(h.side));
      this.seamBleed.releaseIfEmpty(bleedGroup);
    }
    job.dispose();
    return kept2;
  }

  /**
   * A many-plane katana execution cut held as the multi-slash holds its pieces (`sliceOpts.spray`, `HeldSlice`): the
   * pieces pinned together with his insides, a seam on each plane and each line, the lines spraying one after another
   * (the highest first) from `spray.lead` s before the parting with the slice spray's hiss, then the multi-slash's
   * parting (`releaseHeldSlice`) and its spills. Rigid pieces: no ragdoll handoff (the precut is baked without skinning).
   */
  private holdKatana(
    char: CharacterInstance, job: CutJob, damage: DamageInfo, spray: NonNullable<NonNullable<DamageInfo['sliceOpts']>['spray']>,
    parting: Parting, burn: number, machine: boolean, bleedGroup: SliceBloodGroup | null,
  ): void {
    const now = this.ctx.time.elapsed;
    const skin = bleedGroup?.sliceSkin ?? char.skinMaterial;
    const room = this.makeRoom(Math.min(KatanaSlice.maxPieces, job.pieces.length));
    const ints = job.ints;
    const pinned: Parting = { ...parting, pin: true };
    const start = this.halves.length;
    const group = this.nextSliceGroup++;
    let kept = 0;
    job.pieces.forEach((side, i) => {
      const int = ints?.[i] ?? null;
      if (acrossOf(side) < KatanaSlice.minAcross || kept >= room) {
        int?.dispose();
        this.spit(side, damage, burn, machine);
        return;
      }
      kept++;
      if (int) lineCavity(side);
      this.spawn(side, skin, _v2.set(0, 0, 0), side.capNormal, 1, damage, false, burn, machine, pinned, int, null).sliceGroup = group;
    });
    job.pieces = [];
    job.ints = null;
    const pieces = this.halves.slice(start);
    if (pieces.length === 0) return;

    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const h of pieces) {
      const o = h.side.origin;
      minX = Math.min(minX, o.x + h.side.min.x); minY = Math.min(minY, o.y + h.side.min.y); minZ = Math.min(minZ, o.z + h.side.min.z);
      maxX = Math.max(maxX, o.x + h.side.max.x); maxY = Math.max(maxY, o.y + h.side.max.y); maxZ = Math.max(maxZ, o.z + h.side.max.z);
    }
    const snap = snapshotRig(char);
    const scale = snap.scale;
    const refM = (char.bones[HB.hips]?.matrixWorld ?? char.root.matrixWorld).elements;
    const charRight = new THREE.Vector3(refM[0]!, refM[1]!, refM[2]!);
    if (charRight.lengthSq() < 1e-6) charRight.set(1, 0, 0); else charRight.normalize();
    const charForward = new THREE.Vector3(refM[8]!, refM[9]!, refM[10]!);
    if (charForward.lengthSq() < 1e-6) charForward.set(0, 0, 1); else charForward.normalize();
    const fxKind = sliceFxKindOf(machine, damage.vaporize, burn);
    const hold = parting.hold;
    const lead = THREE.MathUtils.clamp(spray.lead ?? SliceTuning.multiSprayLeadSeconds, 0, hold);
    const held = new HeldSlice(
      this.heldSerial++, now,
      new THREE.Vector3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5),
      THREE.MathUtils.clamp(Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5, 0.35 * scale, 1.15 * scale),
      scale, skin, burn, machine, damage.vaporize === true, fxKind, snap, null, job.insides?.cavity ?? null,
      char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale, charRight, charForward, false, this.spillSerial,
      char.organsGone ?? 0, now + hold, now + hold - lead, char.organInjuries,
    );
    held.closed = true;
    held.arteries = swordCut(damage);
    held.bleedGroup = bleedGroup;
    held.stumps = 4;
    held.sprayStep = Math.max(0, spray.step ?? 0);
    for (const h of pieces) held.halves.push(h);

    // Every line: the planes cut (their lines as he stood, `job.segments`) and the lines only drawn (from the pieces).
    const lines: HeldCutRecord[] = [];
    const add = (point: THREE.Vector3, normal: THREE.Vector3, segments: number[], lineOnly: boolean, plane = -1): void => {
      if (segments.length < 9) return;
      const prepared = plane >= 0 && fxKind === 'blood' ? job.ribbons?.[plane] : null;
      if (prepared) job.ribbons![plane] = null;
      const n = normal.clone().normalize();
      const slide = computeSlideDir(n, damage.dir, new THREE.Vector3());
      const dir = damage.dir.clone().addScaledVector(n, -damage.dir.dot(n));
      if (dir.lengthSq() < 1e-4) dir.copy(slide); else dir.normalize();
      lines.push({
        point: point.clone(), normal: n, dir, slide, segments, seamMesh: this.makeSeamMesh(segments, n, fxKind, prepared ?? undefined),
        region: classifySliceRegion(char, point, n), lineOnly,
      });
    };
    job.planes.forEach((p, i) => add(p.point, p.normal, job.segments?.[i] ?? [], false, i));
    for (const l of spray.lines ?? []) {
      const n = l.normal.clone().normalize();
      const segs: number[] = [];
      for (const h of pieces) if (aabbCrossesPlane(h.side, l.point, n)) extractCutSegmentsFromGeo(h.side.geometry, l.point, n, h.side.origin, true, segs);
      add(l.point, n, segs, true);
    }
    // The highest line first: they spray down him.
    const height = (c: HeldCutRecord): number => {
      let y = 0;
      const k = c.segments.length / 9;
      for (let i = 0; i < k; i++) y += c.segments[i * 9 + 1]! + c.segments[i * 9 + 4]!;
      return y / (2 * k);
    };
    lines.sort((a, b) => height(b) - height(a));
    held.cuts.push(...lines);

    // What spills when they part, plane by plane (planned with the precut, so none of it is drawn inside him too).
    if (fxKind === 'blood' && SliceTuning.insides && DevFlags.underSkin) {
      for (const sp of job.spills) {
        const p = job.planes[sp.plane]!;
        for (const b of spillBucketsFor(sp.plan.region)) held.spilledRegions.add(b);
        held.organsGone |= sp.plan.skipOrgans;
        if (sp.plan.skipBrain) held.organsGone |= 1 << Organ.brain;
        held.spills.push({ plan: sp.plan, point: p.point.clone(), normal: p.normal.clone(), slide: computeSlideDir(p.normal, damage.dir, new THREE.Vector3()), seed: this.spillSerial++ });
      }
    }
    this.held.push(held);
  }

  // -------------------------------------------------------------------------------------------
  // The banana peel (`sliceOpts.hinge`, gore/peel.ts)
  // -------------------------------------------------------------------------------------------

  private readonly peels: PeelHinge[] = [];
  /** The last peel made, for gore's reveal and for checks. Null after a cut that made none. */
  lastPeel: PeelHinge | null = null;

  /** Hinged cuts whose joints are still in the world. For checks. */
  get hinges(): number {
    return this.peels.length;
  }

  // -------------------------------------------------------------------------------------------
  // The cleave (`sliceOpts.cleave`, gore/cleave.ts): two halves held where he stood until the scene lets them go
  // -------------------------------------------------------------------------------------------

  /** The cut worked out ahead (`precut`), and the pair that hangs (or last hung). */
  private cleaveJob: CleaveBuild | null = null;
  /** The plates the used cut split ahead, until they are hung on its halves (`attachCleavePlates`). */
  private readonly cleaveSplits: PlateSplits = new Map();
  cleave: CleaveHold | null = null;
  /** How the last cleave was made, for checks. */
  lastCleaveFrom: 'precut' | 'fresh' | '' = '';

  private readonly cleaveDeps: CleaveDeps = {
    weldFor: (char, geometry) => this.weldFor(char, geometry),
    insides: (char, vaporize) => (vaporize || !SliceTuning.insides || !DevFlags.underSkin || !char.bakeInteriorPose ? null : buildCavityOptions(char)),
    boneWeights: computeBoneWeights,
  };

  private newCleave(char: CharacterInstance, plane: CutPlane, vaporize: boolean): CleaveBuild {
    const own = { point: plane.point.clone(), normal: plane.normal.clone().normalize() };
    const job = new CleaveBuild(char, own, vaporize, poseOf(char), epochOf(char), this.cleaveDeps);
    job.born = this.ctx.time.elapsed;
    return job;
  }

  /**
   * The halves hide the arms' blade where it is inside them (`katanaBisect` makes them the view occluder), and that pass
   * draws their materials with no lights: new programs, 45 ms to link if they first meet it on the kill frame. Compiled
   * ahead in the background from stand-ins of the same make, once the cut is worked out.
   */
  private warmCleave(job: CleaveBuild): void {
    const parts = job.preview();
    const warm = this.ctx.render.warmViewOccluder;
    if (!parts || !warm) return;
    // Stand-ins of what the kill will draw: the halves and their insides as `spawn` makes them, and his plates and helmet as
    // the split will hang them (plain meshes: on him they are batched).
    const standIns = (): THREE.Mesh[] => {
      const out: THREE.Mesh[] = [];
      parts.sides.forEach((side, i) => {
        out.push(this.meshFor(side, job.char.skinMaterial, 0));
        const inside = parts.interiors[i];
        if (!inside) return;
        const im = new THREE.InstancedMesh(inside, this.interiorMaterialsFor(inside), 1);
        im.setMatrixAt(0, IDENTITY);
        im.setColorAt(0, burnTint(_tint, 0, 0, 0));
        out.push(im);
      });
      job.char.root.traverse(o => {
        const m = o as THREE.Mesh & { isSkinnedMesh?: boolean };
        if (m.isMesh && !m.isSkinnedMesh) out.push(new THREE.Mesh(m.geometry, m.material));
      });
      return out;
    };
    // The plates and helmet the plane crosses, split now too: the helmet alone is 9 ms of the kill frame otherwise.
    const { point, normal } = job.plane;
    const origins = [parts.sides[0]!.origin, parts.sides[1]!.origin] as const;
    job.char.root.updateMatrixWorld(true);
    job.char.root.traverse(o => {
      const m = o as THREE.Mesh & { isSkinnedMesh?: boolean };
      if (!m.isMesh || m.isSkinnedMesh) return;
      if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
      const box = _cleaveBox.copy(m.geometry.boundingBox!).applyMatrix4(m.matrixWorld);
      if (!box.intersectsPlane(_cleavePlane.setFromNormalAndCoplanarPoint(normal, point))) return;
      const mat = m.material;
      job.splits.set(m, splitGeometry(m.geometry, m.matrixWorld, point, normal, origins, !Array.isArray(mat) && mat.side === THREE.FrontSide));
    });
    // The occluder's pass.
    const stand = new THREE.Group();
    stand.add(...standIns());
    warm.call(this.ctx.render, stand);
    for (const m of stand.children) (m as Partial<THREE.InstancedMesh>).dispose?.();
    // And the world's: drawn once far under the floor, which links their programs, and gone.
    for (const mesh of standIns()) {
      mesh.position.y = -500;
      mesh.frustumCulled = false;
      mesh.onAfterRender = () => {
        mesh.onAfterRender = () => {};
        queueMicrotask(() => {
          mesh.removeFromParent();
          (mesh as Partial<THREE.InstancedMesh>).dispose?.();
        });
      };
      this.ctx.render.scene.add(mesh);
    }
  }

  /** His two halves, held exactly where he stood. Null when it cannot be made (a cut that misses him): cut as before. */
  private cutCleave(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, burn: number): Half[] | null {
    const asked = { point: point.clone(), normal: normal.clone().normalize() };
    const vaporize = damage.vaporize === true;
    let job = this.cleaveJob;
    this.cleaveJob = null;
    if (job && (job.char !== char || job.failed || job.epoch !== epochOf(char) || job.vaporize !== vaporize
      || job.plane.normal.dot(asked.normal) < KatanaSlice.planeCos
      || Math.abs(_v.copy(asked.point).sub(job.plane.point).dot(job.plane.normal)) > CleaveTuning.planeSlack
      || poseMoved(char, job.pose) > CleaveTuning.poseSlack)) {
      job.dispose();
      job = null;
    }
    this.lastCleaveFrom = job ? 'precut' : 'fresh';
    const started = performance.now();
    job ??= this.newCleave(char, asked, vaporize);
    // The plane it was cut on, prepared or not: the halves and their frame go by it.
    const plane = job.plane;
    while (!job.finished) job.step();
    const parts = job.take();
    disposeSplits(this.cleaveSplits);
    for (const [mesh, split] of job.splits) this.cleaveSplits.set(mesh, split);
    job.splits.clear();
    job.dispose();
    this.lastCutMs = performance.now() - started;
    if (!parts) return null;
    const snap = snapshotRig(char);
    const skin = char.skinMaterial;
    const scale = char.rig.height / 1.85;
    const floor = char.root.position.y;
    const front = new THREE.Vector3().setFromMatrixColumn(char.root.matrixWorld, 2);
    front.addScaledVector(plane.normal, -front.dot(plane.normal)).setY(0).normalize();
    const head = new THREE.Vector3().setFromMatrixPosition((char.bones[HumanoidBone.head] ?? char.root).matrixWorld);
    const frame: CleaveFrame = {
      origin: new THREE.Vector3(plane.point.x, floor, plane.point.z),
      normal: plane.normal.clone(),
      front,
      top: head.y + 0.3 * scale,
      foot: new THREE.Vector3(plane.point.x, floor, plane.point.z),
      back: 0.12 * scale,
    };
    // A pair still hanging from before (never in play: one scene at a time) goes on its own way.
    this.cleave?.part();
    // Pinned until `CleaveHold.part` lets them go.
    const parting: Parting = { hold: 1e6, part: 0, slide: 0, pin: true };
    this.roomFor(2);
    const group = this.nextSliceGroup++;
    const make = (i: 0 | 1): Half => {
      const half = this.spawn(parts.sides[i], skin, _v2.set(0, 0, 0), plane.normal, i === 0 ? 1 : -1, damage, false, burn, false, parting, parts.interiors[i], null);
      half.sliceGroup = group;
      half.markSplit(this.ctx.time.elapsed);
      // The energy blade's halves burn away once they are let go, not while he hangs.
      if (half.sear) half.vapor = -1;
      return half;
    };
    const halves: [Half, Half] = [make(0), make(1)];
    if (this.spurts && swordCut(damage)) planArteries(halves, [plane], scale, b => snap.bonesWorld[b]);
    if (!vaporize && !halves[0].dry) this.strands.connect(halves, plane, 'cleave');
    const seed = this.spillSerial++;
    this.cleave = new CleaveHold(halves, frame, {
      scene: this.ctx.render.scene,
      now: () => this.ctx.time.elapsed,
      rag: (h, i) => {
        if (!SliceTuning.ragdoll || h.sear || this.ragCount >= SliceTuning.maxRagHalves) return;
        h.ragPrep = prepareRagSliceFromSnapshot(
          snap, h.side, h.interior?.geometry ?? null, parts.weights, plane.point, plane.normal, false, skin, seed * 7 + i,
          parts.headCenter, parts.headRadius,
        );
        h.anchorBone = h.ragPrep?.anchorBone ?? 0;
      },
    });
    this.enforce();
    return halves.filter(h => this.halves.includes(h));
  }

  /** A cleave's plates: those its plane crosses are split with him, one part on each half; the rest stay on whole. */
  attachCleavePlates(halves: readonly Half[], plates: readonly SlicePlate[]): void {
    const c = this.cleave;
    if (!c || c.halves[0] !== halves[0]) {
      this.attachPlates(halves, plates);
      return;
    }
    const { split, whole } = cleavedPlates(plates);
    this.attachPlates(halves, whole);
    for (const sp of split) {
      sp.mesh.updateWorldMatrix(true, false);
      const mat = sp.mesh.material;
      const parts = this.cleaveSplits.get(sp.mesh) ?? splitGeometry(
        sp.mesh.geometry, sp.mesh.matrixWorld, c.frame.origin, c.frame.normal, [c.halves[0].side.origin, c.halves[1].side.origin],
        !Array.isArray(mat) && mat.side === THREE.FrontSide,
      );
      this.cleaveSplits.delete(sp.mesh);
      for (const i of [0, 1] as const) {
        const geometry = parts[i];
        if (!geometry) continue;
        const half = c.halves[i];
        const clone = new THREE.Mesh(geometry, mat);
        clone.castShadow = true;
        half.mesh.add(clone);
        (half.plates ??= []).push({ mesh: clone, bone: sp.bone, searMats: null, limbBind: null, ownGeometry: true });
        c.add(i, geometry);
      }
    }
    // Split ahead and not wanted (a plate shot off since, or one the damage model left whole).
    disposeSplits(this.cleaveSplits);
  }

  private readonly peelJobs: PeelBuild[] = [];
  /** How the last peel was made, for checks: 'precut' when a prepared one was taken, 'fresh' when it was cut then. */
  lastPeelFrom: 'precut' | 'fresh' | '' = '';
  /** Milliseconds the last peel's stages took, wherever they ran: the bake, the waist, the split, the arms. For checks. */
  readonly lastPeelStages = [0, 0, 0, 0, 0, 0, 0];

  /**
   * Starts working out a peel of `char` on the kill's plane (`planes[0]`) from his pose now: the bake now, then a stage a
   * frame (`PeelBuild`). The kill that comes for him with the same plane, the same `hinge.at` and `reveal`, and his pose
   * not moved, only places the pieces.
   */
  private precutPeel(char: CharacterInstance, plane: CutPlane, opts: NonNullable<DamageInfo['sliceOpts']>, machine: boolean, limp: boolean): void {
    const at = typeof opts.hinge === 'object' && opts.hinge.at ? opts.hinge.at.clone() : null;
    const frame = peelFrame(char, plane.point, plane.normal, at);
    if (!frame) return;
    while (this.peelJobs.length >= KatanaSlice.maxJobs) this.peelJobs.shift()!.dispose();
    const reveal = opts.reveal === true;
    const job = new PeelBuild(char, frame, at, reveal, machine, limp, poseOf(char), epochOf(char), this.peelDeps, this.peelInsides(char, machine, limp, reveal));
    job.born = this.ctx.time.elapsed;
    this.peelJobs.push(job);
  }

  private readonly peelDeps = {
    crossings: (char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3) => this.crossings(char, point, normal),
    weldFor: (char: CharacterInstance, geometry: THREE.BufferGeometry) => this.weldFor(char, geometry),
    moved: (char: CharacterInstance, pose: Float32Array) => poseMoved(char, pose) > KatanaSlice.poseSlack,
  };

  /**
   * A peel's real insides (as a plain katana slice has them, `cut`): not on a machine, nor with the energy blade (`limp`
   * false), nor with the insides turned off (`?sliceinsides=0`). Revealed, the organs `revealCut` throws out are not
   * drawn inside him too.
   */
  private peelInsides(char: CharacterInstance, machine: boolean, limp: boolean, reveal: boolean): PeelInsides | null {
    if (machine || !limp || !SliceTuning.insides || !DevFlags.underSkin || !char.bakeInteriorPose) return null;
    const info = buildCavityOptions(char);
    return { cavity: info.cavity, headCenter: info.headCenter, headRadius: info.headRadius, skipOrgans: reveal ? revealedOrgans(char.organsGone ?? 0) : 0 };
  }

  /** The prepared peel for `char` if it is the one asked for and he has not moved since; taken off the list either way. */
  private takePeel(char: CharacterInstance, frame: PeelFrame, at: THREE.Vector3 | null, reveal: boolean, machine: boolean, limp: boolean, insides: boolean): PeelBuild | null {
    const i = this.peelJobs.findIndex(j => j.char === char);
    if (i < 0) return null;
    const job = this.peelJobs[i]!;
    this.peelJobs.splice(i, 1);
    const sameAt = (job.at === null) === (at === null) && (!at || job.at!.distanceTo(at) <= KatanaSlice.planeOffset)
      // The waist it cut: through the same hinge centre, square to the same up (a default hinge moves with the kill point).
      && job.frame.centre.distanceTo(frame.centre) <= KatanaSlice.planeOffset && job.frame.up.dot(frame.up) >= KatanaSlice.planeCos;
    if (job.failed || job.epoch !== epochOf(char) || !sameAt || job.reveal !== reveal || job.machine !== machine || job.limp !== limp
      || (job.insides !== null) !== insides
      || !samePlanes([{ point: job.frame.point, normal: job.frame.n }], [{ point: frame.point, normal: frame.n }])
      || poseMoved(char, job.pose) > KatanaSlice.poseSlack) {
      job.dispose();
      return null;
    }
    return job;
  }

  /**
   * A cut that stops at the low end and folds open there. A full plane from his belly to his shoulder would go on down
   * through a leg, so it is two cuts (`PeelBuild`): his waist across (`up`, through the hinge), which takes his hips and
   * legs off as the base, then the kill's plane through the rest only. Each top is held to the base by a revolute joint
   * and turns out about it as it lets go, its cut face turning towards the camera; its arm hangs loose on two bodies of
   * its own. Null when it cannot be made (not a man's rig, a plane square to his trunk, a cut that misses), and the caller
   * cuts as before.
   */
  private cutPeel(
    char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, damage: DamageInfo, opts: NonNullable<DamageInfo['sliceOpts']>,
    burn: number, machine: boolean,
  ): Half[] | null {
    const hinge = typeof opts.hinge === 'object' ? opts.hinge : {};
    const at = hinge.at ? hinge.at.clone() : null;
    const frame = peelFrame(char, point, normal, at);
    if (!frame) {
      this.dropJob(char);
      return null;
    }
    const reveal = opts.reveal === true;
    const limp = !damage.vaporize;
    const started = performance.now();
    const insides = this.peelInsides(char, machine, limp, reveal);
    let job = this.takePeel(char, frame, at, reveal, machine, limp, insides !== null);
    this.lastPeelFrom = job ? 'precut' : 'fresh';
    this.dropJob(char);
    if (!job) job = new PeelBuild(char, frame, at, reveal, machine, limp, poseOf(char), epochOf(char), this.peelDeps, insides);
    while (!job.finished) job.step();
    for (let i = 0; i < this.lastPeelStages.length; i++) this.lastPeelStages[i] = job.ms[i] ?? 0;
    const parts = job.take();
    job.dispose();
    this.lastCutMs = performance.now() - started;
    if (!parts) return null;
    const { centre, up, out, n } = frame;

    // The pieces, held still through the hold and let go together. The base's burn shows no seam: its cut is the hidden
    // waist, and the energy blade's seam is the kill's diagonal alone.
    const parting: Parting = { hold: THREE.MathUtils.clamp(opts.hold ?? SliceTuning.holdSeconds, 0, KatanaSlice.holdMax), part: 0, slide: 0, pin: true };
    const baseSkin = char.skinMaterial;
    const bleedGroup = this.startSeamBleed(
      char,
      baseSkin,
      [{ point: centre, normal: up }, { point, normal: n }],
      burn,
      machine,
      damage.vaporize,
    );
    const skin = bleedGroup?.sliceSkin ?? baseSkin;
    // Room for its three pieces under the hard cap at once, burning pieces counted (a burning piece is not put down).
    this.roomFor(3);
    // Each with its real insides, if it has them (`PeelBuild.insides`). The tops have no rag handoff: the hinge drives them.
    // The base (his hips and legs) goes over as a ragdoll when he is let go, the tops' hinges held to its pelvis (`hub`):
    // his legs never stand on their own.
    const basePrep = !machine && parts.weights && SliceTuning.ragdoll
      ? prepareRagSliceFromSnapshot(snapshotRig(char), parts.base, null, parts.weights, centre, up, false, skin, epochOf(char) * 13 + 5)
      : null;
    const group = this.nextSliceGroup++;
    const baseHalf = this.spawn(parts.base, skin, _v2.set(0, 0, 0), up, -1, damage, false, burn, machine, { ...parting, seam: false }, parts.baseInt, basePrep);
    const topA = this.spawn(parts.a, skin, _v2.set(0, 0, 0), n, 1, damage, false, burn, machine, parting, parts.aInt, null);
    const topB = this.spawn(parts.b, skin, _v2.set(0, 0, 0), n, -1, damage, false, burn, machine, parting, parts.bInt, null);
    baseHalf.sliceGroup = topA.sliceGroup = topB.sliceGroup = group;
    // The base goes over with the blade a little; the tops are what move.
    baseHalf.slide.copy(damage.dir).addScaledVector(up, -damage.dir.dot(up)).clampLength(0, 1).multiplyScalar(0.3);

    while (this.peels.length >= PeelTuning.maxHinges) this.dissolve(this.peels[0]!);
    const peel = new PeelHinge(baseHalf, [topA, topB]);
    peel.centre.copy(centre);
    peel.up.copy(up);
    peel.out.copy(out);
    const angle = THREE.MathUtils.clamp(hinge.angle ?? PeelTuning.angle, 0.2, PeelTuning.angleMax);
    const spin = THREE.MathUtils.clamp(hinge.spin ?? PeelTuning.spin, 0, PeelTuning.spinMax);
    const halfWidth = (char.rig.bones[HumanoidBone.spine]!.hit?.radius ?? 0.135) * PeelTuning.pivotOut;
    // Where the camera is, level from the hinge: each cut face turns towards it as it opens (his front with none).
    const view = _o.copy(this.ctx.render.camera?.position ?? centre).sub(centre);
    view.addScaledVector(up, -view.dot(up));
    if (view.lengthSq() < 1e-4) {
      view.setFromMatrixColumn(char.root.matrixWorld, 2);
      view.addScaledVector(up, -view.dot(up));
    }
    view.normalize();
    const { R, world } = this.ctx.physics;
    [topA, topB].forEach((t, i) => {
      const sign = i === 0 ? 1 : -1;
      // Its pivot: out from the cut's centre towards its own side, half way to its middle, so its inner edge parts first
      // and its weight is outside the pivot (at the outer edge of the waist, the top with his head was held shut by it).
      const reach = Math.max(0, _v.copy(t.side.origin).sub(centre).dot(out) * sign);
      const pivot = new THREE.Vector3().copy(centre).addScaledVector(out, sign * THREE.MathUtils.clamp(reach * 0.5, 0.02, halfWidth));
      // The line it turns about: square to his trunk and to the way it folds, tilted so the turn also swings its cut face
      // (facing the other top) round towards the camera: the opening is seen, not its edge.
      const axis = new THREE.Vector3().crossVectors(up, out).multiplyScalar(sign);
      const face = _d.copy(out).multiplyScalar(-sign);
      axis.addScaledVector(_v.crossVectors(face, view), PeelTuning.toward).normalize();
      const onBase = pivot.clone().sub(baseHalf.side.origin);
      const onTop = pivot.clone().sub(t.side.origin);
      const joint = world.createImpulseJoint(R.JointData.revolute(onBase, onTop, axis), baseHalf.body!, t.body!, true) as RAPIER.RevoluteImpulseJoint;
      // Outward is positive about this axis (`peel.test.ts` measures it). Limits set on the joint data are not read for a
      // revolute joint: they are set on the joint.
      joint.setLimits(-PeelTuning.inward, angle);
      // Heavy: the hinge's motor holds the fold to its pace (`angle` over `foldSeconds`) whatever its weight would do.
      joint.configureMotorVelocity(angle / PeelTuning.foldSeconds, PeelTuning.foldStrength);
      joint.setContactsEnabled(false);
      peel.joints.push(joint);
      peel.onBase.push(onBase);
      peel.onTop.push(onTop);
      peel.axes.push(axis);
      // Turning out about the pivot as it lets go, and moving as that turn moves it, so the joint has nothing to undo;
      // heavy, so the fold takes most of a second.
      t.spin.copy(axis).multiplyScalar(spin);
      t.slide.crossVectors(t.spin, _v.copy(t.side.origin).sub(pivot)).clampLength(0, KatanaSlice.maxSpeed);
      t.body!.setAngularDamping(PeelTuning.damping);
      // The tops meet along the cut and would push each other off: they touch the world and loose pieces only.
      t.body!.collider(0).setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Gib));
      t.peel = peel;
      t.pivot.copy(pivot);
      const rests = i === 0 ? parts.limbsA : parts.limbsB;
      if (rests.length > 0 && t.sear === null) this.hangLimbs(t, rests);
    });
    baseHalf.peel = peel;
    this.peels.push(peel);
    this.lastPeel = peel;

    const { fx } = this.ctx;
    if (machine) {
      fx.sparks(point, n, 14, 0xffd080);
      fx.sparks(point, _d.copy(n).negate(), 14, 0xffd080);
      this.ctx.audio?.play('impact_armor', { position: point, volume: 0.9, pitch: 0.85 });
    } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
      fx.embers(point, 4, 0.3);
    } else if (damage.vaporize) {
      fx.sparks(point, n, 14, 0xffb060);
      fx.sparks(point, _d.copy(n).negate(), 14, 0xffb060);
    } else {
      fx.bloodJet(point, _d.copy(damage.dir), 0.5);
      this.blood.fan(point, damage.dir, 1.25);
      this.blood.castOff(point, damage.dir, 0.9 + Math.random() * 0.6);
      this.blood.splatterAlong(point, damage.dir, 5, 7, 0.6);
      this.blood.spray(point, damage.dir, 10, 9, 0.5, 0.12);
    }
    if (machine || damage.vaporize) this.ctx.render.lights?.flash(point, 0xffa860, 4, 5, 0.25);
    this.enforce();
    // Its own three, not the list from where it stood before: the cap may have taken older pieces out of it.
    const keptPeel = [baseHalf, topA, topB].filter(h => this.halves.includes(h));
    if (topA.cutFace && !topA.dry) this.strands.connect(peel.tops, { point, normal: n });
    if (bleedGroup) {
      for (const h of keptPeel) this.seamBleed.attachHalf(bleedGroup, h);
      this.seamBleed.releaseIfEmpty(bleedGroup);
    }
    return keptPeel;
  }

  /**
   * Room for `want` new pieces under `SliceTuning.hardCap` now, every piece not sinking counted, burning ones too: the
   * oldest steady pieces sink (`makeRoom`), and if that is not enough the oldest burning ones go at once, as ash.
   */
  private roomFor(want: number): void {
    let short = want - this.makeRoom(want);
    for (let i = 0; i < this.halves.length && short > 0; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor < 0) continue;
      this.ctx.fx.embers(_v.copy(h.side.capCenter).applyQuaternion(h.mesh.quaternion).add(h.mesh.position), 4, 0.3);
      this.remove(h);
      this.halves.splice(i--, 1);
      short--;
    }
  }

  /**
   * His arm on a top hangs loose: an upper arm and a forearm body, each a capsule on the bone as cut, held by a ball joint
   * at the shoulder and a hinge at the elbow within the rig's bend, touching the world only. Held still with the top until
   * it lets go. The top's arm vertices follow the two bodies each frame (`deformLimb`).
   */
  private hangLimbs(top: Half, rests: readonly LimbRest[]): void {
    const { R, world } = this.ctx.physics;
    const geo = top.side.geometry;
    // The arm swings past the piece's box: drawn whatever its sphere says while it can.
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), top.side.max.length() + 0.8);
    top.limbs = [];
    for (const rest of rests) {
      const cu = rest.shoulder.clone().lerp(rest.elbow, 0.5);
      const cf = rest.elbow.clone().lerp(rest.wrist, 0.5);
      const body = (c: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: number): RAPIER.RigidBody => {
        const rb = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(c.x, c.y, c.z).setGravityScale(0)
            .setLinearDamping(0.2).setAngularDamping(PeelTuning.limbDamping),
        );
        const len = Math.max(a.distanceTo(b), 0.02);
        const q = new THREE.Quaternion().setFromUnitVectors(_up, _v.copy(b).sub(a).normalize());
        world.createCollider(
          R.ColliderDesc.capsule(len * 0.5, r).setRotation(q).setDensity(SliceTuning.density).setFriction(0.7)
            .setCollisionGroups(groups(CG.Ragdoll, CG.World)),
          rb,
        );
        return rb;
      };
      const upper = body(cu, rest.shoulder, rest.elbow, rest.ru);
      const fore = body(cf, rest.elbow, rest.wrist, rest.rf);
      const shoulder = world.createImpulseJoint(
        R.JointData.spherical(rest.shoulder.clone().sub(top.side.origin), rest.shoulder.clone().sub(cu)), top.body!, upper, true,
      );
      shoulder.setContactsEnabled(false);
      const elbow = world.createImpulseJoint(
        R.JointData.revolute(rest.elbow.clone().sub(cu), rest.elbow.clone().sub(cf), rest.elbowAxis), upper, fore, true,
      ) as RAPIER.RevoluteImpulseJoint;
      // The rig's elbow bends the forearm by a negative turn about its x, 0 to -2.4 from straight; the bodies are made
      // unturned, so the limits are from the bend he had when cut.
      elbow.setLimits(-2.4 - rest.elbowAngle - 0.05, -rest.elbowAngle + 0.05);
      elbow.setContactsEnabled(false);
      top.limbs.push(new Limb(rest, upper, fore, [shoulder, elbow], cu, cf));
    }
  }

  /** The loose arms of a piece leave the world, joints first; the arm stays where it last hung. */
  private dropLimbs(h: Half): void {
    if (!h.limbs) return;
    const world = this.ctx.physics.world;
    for (const l of h.limbs) {
      for (const j of l.joints) if (j.isValid()) world.removeImpulseJoint(j, true);
      world.removeRigidBody(l.upper);
      world.removeRigidBody(l.fore);
    }
    h.limbs = null;
  }

  /** A piece's loose arms let go with it: falling, at the speed its turn gives them. */
  private releaseLimbs(h: Half): void {
    if (!h.limbs) return;
    const { R } = this.ctx.physics;
    for (const l of h.limbs) {
      for (const [b, c] of [[l.upper, l.cu], [l.fore, l.cf]] as const) {
        b.setBodyType(R.RigidBodyType.Dynamic, true);
        b.setGravityScale(RagTuning.gravityScale, true);
        b.setLinvel(_v.crossVectors(h.spin, _d.copy(c).sub(h.pivot)), true);
        b.setAngvel(h.spin, true);
      }
    }
  }

  /** A piece's arm vertices placed by its loose arms' bodies, this frame. */
  private bendLimbs(h: Half): void {
    const geo = h.side.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const quat = geo.getAttribute('aSkinQuat') as THREE.BufferAttribute | undefined;
    const top = this.poseOf(h.body!, _topPose);
    for (const l of h.limbs!) {
      deformLimb(l.rest, top, h.side.origin, this.poseOf(l.upper, _upperPose), l.cu, this.poseOf(l.fore, _forePose), l.cf,
        pos.array as Float32Array, (nor?.array as Float32Array) ?? null, (quat?.array as Float32Array) ?? null);
    }
    pos.needsUpdate = true;
    if (nor) nor.needsUpdate = true;
    if (quat) quat.needsUpdate = true;
    if (h.plates) {
      h.mesh.updateMatrixWorld(true);
      _mBoneInv.copy(h.mesh.matrixWorld).invert();
      for (const ap of h.plates) {
        const b = ap.limbBind;
        if (!b) continue;
        const p = this.poseOf(b.body, _upperPose);
        _sScale.set(1, 1, 1);
        _mHalf.compose(p.t, p.q, _sScale);
        _mDelta.compose(b.localPos, b.localQuat, b.localScale);
        _mHalf.multiply(_mDelta).premultiply(_mBoneInv);
        _mHalf.decompose(ap.mesh.position, ap.mesh.quaternion, ap.mesh.scale);
      }
    }
  }

  /** A body's pose into `out`, read in place (no allocation). */
  private poseOf(body: RAPIER.RigidBody, out: { t: THREE.Vector3; q: THREE.Quaternion }): { t: THREE.Vector3; q: THREE.Quaternion } {
    body.translation(out.t as never);
    body.rotation(out.q as never);
    return out;
  }

  /** A peel's joints leave the world and its pieces go on free (one of them frozen, gone, or the hinge cap reached). */
  private dissolve(peel: PeelHinge): void {
    const world = this.ctx.physics.world;
    for (const j of peel.joints) if (j.isValid()) world.removeImpulseJoint(j, true);
    peel.joints.length = 0;
    if (peel.base.hub) {
      world.removeRigidBody(peel.base.hub);
      peel.base.hub = null;
    }
    peel.base.peel = null;
    for (const t of peel.tops) t.peel = null;
    const i = this.peels.indexOf(peel);
    if (i >= 0) this.peels.splice(i, 1);
    if (this.lastPeel === peel) this.lastPeel = null;
  }

  /**
   * Every piece of a peel has lain calm `settle` seconds: only then may one of them be frozen. The base gone to a ragdoll
   * counts by its ragdoll (a top resting still at its fold's limit over his legs must not freeze in the air as they go).
   */
  private peelCalm(peel: PeelHinge, settle: number): boolean {
    if (peel.base.body && peel.base.calm <= settle) return false;
    if (peel.base.ragAt > 0) return false;
    if (peel.base.rag && peel.base.rag.active && peel.base.rag.calm <= SliceTuning.ragSettle) return false;
    for (const t of peel.tops) if (t.body && t.calm <= settle) return false;
    return true;
  }

  /**
   * Room for `want` new pieces under `SliceTuning.hardCap`, every piece not sinking counted, burning ones too: the oldest
   * steady pieces sink to make it (a burning piece cannot be put down, it is ash in a second). Returns how many fit.
   */
  private makeRoom(want: number): number {
    let live = 0;
    for (const h of this.halves) if (h.sinking < 0) live++;
    for (let i = 0; i < this.halves.length && live + want > SliceTuning.hardCap; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      this.sink(h);
      live--;
    }
    return Math.max(0, Math.min(want, SliceTuning.hardCap - live));
  }

  /** A piece too small to keep: a spit of blood where it was (sparks off a machine or a burning cut, ash off a burnt one). */
  private spit(side: CutSide, damage: DamageInfo, burn: number, machine: boolean): void {
    const at = _v.copy(side.capCenter).add(side.origin);
    if (machine || damage.vaporize) this.ctx.fx.sparks(at, side.capNormal, 4, 0xffb060);
    else if (burn >= FireTuning.sootFrom) this.ctx.fx.embers(at, 2, 0.2);
    else this.blood.spray(at, side.capNormal, 4, 3, 0.7, 0.06);
    side.geometry.dispose();
  }

  /**
   * Phase 3 handoff: promotes a multi-bone rigid sliced half into a live `Rag` ragdoll with zero position/lighting
   * discontinuity, preserving exact linear/angular velocity, re-anchoring hanging gut ropes and blood sprays onto
   * the open cavity bone, and nudging upright standing legs so knees buckle naturally.
   */
  private handoffToRag(h: Half): void {
    const prep = h.ragPrep;
    h.ragPrep = null;
    const body = h.body;
    if (!prep || !body || h.sinking >= 0 || h.vapor >= 0) return;

    body.translation(h.p);
    body.rotation(h.q);
    body.linvel(h.v);
    body.angvel(h.w);

    const defs = prep.rig.bones;
    const rigLen = defs.length;
    const ragRoot = new THREE.Group();
    ragRoot.name = 'gore.slicedRag';
    const ragBones: THREE.Bone[] = new Array(rigLen);
    for (let b = 0; b < rigLen; b++) {
      const bone = new THREE.Bone();
      bone.name = defs[b]!.name;
      bone.position.copy(prep.localPos[b]!);
      bone.quaternion.copy(prep.localQuat[b]!);
      ragBones[b] = bone;
    }
    for (let b = 0; b < rigLen; b++) {
      const p = defs[b]!.parent;
      if (p >= 0) ragBones[p]!.add(ragBones[b]!);
      else ragRoot.add(ragBones[b]!);
    }

    // Place ragRoot at `M_delta * parentRootWorld` where `M_delta = M_half * Translate(-side.origin)`.
    // Every bone then satisfies `B_now[b] * boneInverses[b] === M_half`, giving exact zero-jump vertex parity.
    _sScale.set(1, 1, 1);
    _mHalf.compose(h.p, h.q, _sScale);
    _mTransNegOrigin.makeTranslation(-h.side.origin.x, -h.side.origin.y, -h.side.origin.z);
    _mDelta.multiplyMatrices(_mHalf, _mTransNegOrigin);
    _mRootWorld.multiplyMatrices(_mDelta, prep.parentRootWorld);
    _mRootWorld.decompose(ragRoot.position, ragRoot.quaternion, ragRoot.scale);
    ragRoot.updateMatrixWorld(true);

    const skeleton = makeSliceSkeleton(ragBones, prep.boneInverses);
    const outerMats = (h.side.hasLining || h.side.hasCavity) ? [prep.skin, this.cap(), this.cavityWall()] : [prep.skin, this.cap()];
    const outerSkin = new THREE.SkinnedMesh(h.side.geometry, outerMats);
    outerSkin.castShadow = true;
    outerSkin.receiveShadow = true;
    outerSkin.frustumCulled = false;
    ragRoot.add(outerSkin);
    outerSkin.bind(skeleton, new THREE.Matrix4());

    let intSkin: THREE.SkinnedMesh | null = null;
    if (h.interior && !h.interior.geometry.getAttribute('skinIndex')) {
      // Insides without skinning (a peel's base: his pelvis, the bowel, the base of his spine) ride his hips bone whole.
      const hipsBone = ragBones[HB.hips] ?? ragBones[prep.chainRoot]!;
      const im = h.interior;
      h.mesh.updateMatrixWorld(true);
      _mHalf.copy(im.matrixWorld);
      hipsBone.updateWorldMatrix(true, false);
      _mBoneInv.copy(hipsBone.matrixWorld).invert().multiply(_mHalf);
      im.removeFromParent();
      _mBoneInv.decompose(im.position, im.quaternion, im.scale);
      hipsBone.add(im);
      h.interior = null;
      h.hipsInterior = im;
    } else if (h.interior) {
      const intGeo = h.interior.geometry;
      intSkin = new THREE.SkinnedMesh(intGeo, this.interiorMaterialsFor(intGeo));
      intSkin.castShadow = false;
      intSkin.receiveShadow = true;
      intSkin.frustumCulled = false;
      ragRoot.add(intSkin);
      intSkin.bind(skeleton, new THREE.Matrix4());
      h.interior.removeFromParent();
      h.interior.dispose();
      h.interior = null;
    }

    ragRoot.userData.detachedFrame = h.mesh.userData.detachedFrame;
    this.ctx.render.scene.add(ragRoot);

    // Seed each bone with the exact rigid-body velocity field `v + w x (p_bone - worldCom)` at handoff, plus realistic joint collapse.
    body.worldCom(_com);
    const seeds = new Float32Array(rigLen * SEED_STRIDE);
    for (let b = 0; b < rigLen; b++) {
      const o = b * SEED_STRIDE;
      _bPos.setFromMatrixPosition(ragBones[b]!.matrixWorld).sub(_com);
      // v_bone = h.v + h.w x _bPos
      seeds[o] = h.v.x + (h.w.y * _bPos.z - h.w.z * _bPos.y);
      seeds[o + 1] = h.v.y + (h.w.z * _bPos.x - h.w.x * _bPos.z);
      seeds[o + 2] = h.v.z + (h.w.x * _bPos.y - h.w.y * _bPos.x);
      seeds[o + 3] = h.w.x;
      seeds[o + 4] = h.w.y;
      seeds[o + 5] = h.w.z;
    }

    if (prep.motion) seeds.set(prep.motion);

    const asym = (prep.seed & 1) === 0 ? 1 : -1;
    if (prep.buckleLegs) {
      // Standing legs: nudge knees forward/back along character's local +X pitch axis and drop hips slightly so
      // knees dramatically buckle and crumple instead of balancing upright on capsule heels.
      const hm = ragBones[HB.hips]!.matrixWorld.elements;
      _bRight.set(hm[0]!, hm[1]!, hm[2]!);
      if (_bRight.lengthSq() < 1e-6) _bRight.set(1, 0, 0);
      else _bRight.normalize();
      const ho = HB.hips * SEED_STRIDE;
      seeds[ho + 1]! -= 0.75;
      seeds[ho]! += _bRight.x * 0.35 * asym;
      seeds[ho + 2]! += _bRight.z * 0.35 * asym;
      seeds[ho + 3]! += _bRight.x * -0.9;
      seeds[ho + 4]! += 0.9 * asym;
      seeds[ho + 5]! += _bRight.z * -0.9;

      const addPitch = (boneIdx: number, rate: number): void => {
        const o = boneIdx * SEED_STRIDE;
        seeds[o + 3]! += _bRight.x * rate;
        seeds[o + 4]! += _bRight.y * rate;
        seeds[o + 5]! += _bRight.z * rate;
      };
      addPitch(HB.thighL, -2.2 - 0.6 * asym);
      addPitch(HB.thighR, -2.2 + 0.6 * asym);
      addPitch(HB.shinL, 3.0 + 0.7 * asym);
      addPitch(HB.shinR, 3.0 - 0.7 * asym);
    } else if (prep.isUpper) {
      // Upper half: subtle secondary flop on head and arms as it slides off the cut plane.
      const addSpin = (boneIdx: number, wx: number, wy: number, wz: number): void => {
        if (boneIdx >= rigLen || !prep.mask[boneIdx]) return;
        const o = boneIdx * SEED_STRIDE;
        seeds[o + 3]! += wx;
        seeds[o + 4]! += wy;
        seeds[o + 5]! += wz;
      };
      addSpin(HB.head, 1.2 * asym, 0.7, -1.1 * asym);
      addSpin(HB.upperArmL, -1.1, 0.4 * asym, 1.3);
      addSpin(HB.upperArmR, -0.9, -0.4 * asym, -1.3);
      addSpin(HB.foreArmL, -1.4, 0, 0.6);
      addSpin(HB.foreArmR, -1.2, 0, -0.6);
    }

    const ragSource: RagSource = { rig: prep.rig, root: ragRoot, bones: ragBones };
    const rag = new Rag(this.ctx.physics, ragSource, {
      chainRoot: prep.chainRoot,
      mask: prep.mask,
      seeds,
      membership: CG.Ragdoll,
      collidesWith: CG.World | CG.Ragdoll,
      restitution: 0.04,
      friction: 0.72,
      muscles: true,
    });
    skeleton.update();

    const anchorObj = ragBones[prep.anchorBone] ?? ragBones[prep.chainRoot]!;
    // Re-anchor hanging gut ropes seamlessly onto the live cavity bone.
    this.onReanchor?.(h.mesh, anchorObj, ragRoot);
    if (h.artery?.id) this.spurts?.reanchor(h.artery.id, anchorObj, ragRoot, prep.boneInverses[prep.anchorBone]!);

    // Re-attach stump blood spray (or Knee Flurry arterial blood trail) onto the live cavity bone at the exact cut cap center.
    if (h.emitter) {
      h.emitter.stop();
      _v.copy(h.side.capCenter).applyQuaternion(h.q).add(h.p);
      anchorObj.updateWorldMatrix(true, false);
      _mBoneInv.copy(anchorObj.matrixWorld).invert();
      _v.applyMatrix4(_mBoneInv);
      const now = this.ctx.time.elapsed;
      const trailRem = h.trailUntil > 0 ? h.trailUntil - now : 0;
      const preset = trailRem > 0.05 ? 'flurryBloodTrail' : 'stumpSpray';
      const dur = trailRem > 0.05 ? trailRem : 3.2;
      h.emitter = this.ctx.fx.attachEmitter(anchorObj, preset, _v.clone(), dur) ?? null;
    }

    // Carry uncrossed armour plates / worn helmets onto the live ragdoll bones before retiring `h.mesh`.
    if (h.plates) {
      h.mesh.updateMatrixWorld(true);
      for (const ap of h.plates) {
        const target = (ap.bone >= 0 && ap.bone < ragBones.length && prep.mask[ap.bone])
          ? ragBones[ap.bone]!
          : anchorObj;
        target.updateWorldMatrix(true, false);
        _mHalf.copy(ap.mesh.matrixWorld);
        _mBoneInv.copy(target.matrixWorld).invert().multiply(_mHalf);
        ap.mesh.removeFromParent();
        _mBoneInv.decompose(ap.mesh.position, ap.mesh.quaternion, ap.mesh.scale);
        target.add(ap.mesh);
        ap.limbBind = null;
      }
    }

    // Retire the Phase 1/2 rigid body and InstancedMesh wrapper (geometries are now owned by outerSkin / intSkin). A peel's
    // base keeps its body as the hub its tops' hinges hold to (revolute joints assume both bodies as they were made, so
    // they are not moved): weightless, touching nothing, welded to the ragdoll's pelvis.
    this.clearSiblingJointsFor(body);
    if (h.peel && h.peel.base === h) this.weldHub(h, body, rag);
    else this.ctx.physics.world.removeRigidBody(body);
    h.body = null;
    h.ccd = false;
    h.mesh.removeFromParent();
    (h.mesh as Partial<THREE.InstancedMesh>).dispose?.();

    const fireProxy = new THREE.Object3D();
    fireProxy.name = 'gore.slicedFireProxy';
    this.ctx.render.scene.add(fireProxy);

    h.rag = rag;
    if (h.sliceGroup > 0) {
      for (let i = 0; i < this.halves.length; i++) {
        const sib = this.halves[i]!;
        if (sib !== h && sib.sliceGroup === h.sliceGroup && sib.rag && sib.rag.active) {
          rag.suppressAllContacts(sib.rag, 0.28);
        }
      }
    }
    h.ragRoot = ragRoot;
    h.fireProxy = fireProxy;
    h.skeleton = skeleton;
    h.ragBones = ragBones;
    h.skinMesh = outerSkin;
    h.interiorSkin = intSkin;
    h.anchorBone = prep.anchorBone;
    h.age = 0;
    h.calm = 0;
    h.p.copy(rag.center);
    h.syncTint();
    this.syncFireProxy(h);
    this.seamBleed.onHandoffToRag(h);
  }

  /**
   * A peel's base gone to a ragdoll: its old body becomes the hub its tops' hinges hold to, welded to the ragdoll's pelvis
   * with the two as they are now, so it moves with his hips. It touches nothing and keeps half its weight
   * (`HUB_WEIGHT`): his legs are the ragdoll's, and the tops' weight pulls on his pelvis through it.
   */
  private weldHub(h: Half, body: RAPIER.RigidBody, rag: Rag): void {
    const { R, world } = this.ctx.physics;
    const pelvis = rag.partFor(HB.hips).body;
    for (let i = 0; i < body.numColliders(); i++) {
      const c = body.collider(i);
      c.setCollisionGroups(0);
      c.setDensity(SliceTuning.density * HUB_WEIGHT);
    }
    const pt = pelvis.translation(), pq = pelvis.rotation();
    const ht = body.translation(), hq = body.rotation();
    const pInv = _hubQ.set(pq.x, pq.y, pq.z, pq.w).invert();
    const hInv = _hubQ2.set(hq.x, hq.y, hq.z, hq.w).invert();
    // The joint's frame: at the pelvis, square with the world, in each body's own frame.
    const onHub = _hubV.set(pt.x - ht.x, pt.y - ht.y, pt.z - ht.z).applyQuaternion(hInv);
    world.createImpulseJoint(
      R.JointData.fixed({ x: 0, y: 0, z: 0 }, { x: pInv.x, y: pInv.y, z: pInv.z, w: pInv.w }, { x: onHub.x, y: onHub.y, z: onHub.z }, { x: hInv.x, y: hInv.y, z: hInv.z, w: hInv.w }),
      pelvis, body, true,
    );
    h.hub = body;
  }

  /** Updates `fireProxy` world position and local AABB from the live `Rag` parts so flames track moving ragdolled halves. */
  private syncFireProxy(h: Half): void {
    const rag = h.rag;
    const proxy = h.fireProxy;
    if (!rag || !proxy) return;
    const cx = rag.center.x, cy = rag.center.y, cz = rag.center.z;
    proxy.position.set(cx, cy, cz);
    proxy.updateMatrixWorld(true);
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    const parts = rag.parts;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const dx = part.p.x - cx, dy = part.p.y - cy, dz = part.p.z - cz;
      const r = 0.09;
      if (dx - r < minX) minX = dx - r;
      if (dy - r < minY) minY = dy - r;
      if (dz - r < minZ) minZ = dz - r;
      if (dx + r > maxX) maxX = dx + r;
      if (dy + r > maxY) maxY = dy + r;
      if (dz + r > maxZ) maxZ = dz + r;
    }
    if (minX <= maxX) {
      h.ragMin.set(minX, minY, minZ);
      h.ragMax.set(maxX, maxY, maxZ);
    } else {
      h.ragMin.set(-0.12, -0.12, -0.12);
      h.ragMax.set(0.12, 0.12, 0.12);
    }
  }

  /**
   * A broken piece of a trunk (torso.ts), thrown from where it sits at `p`, `q`. Its geometry is the kit's and stays. `v`
   * is at full gravity: under the tempo dial it is slowed by its square root, as a limb's throw is, so it lands as far.
   */
  throwPiece(side: CutSide, skin: THREE.Material, p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, spin: number, burn = 0, cap: THREE.Material | null = null): Half {
    const { R, world } = this.ctx.physics;
    const mesh = cap ? new THREE.Mesh(side.geometry, [skin, cap]) : this.meshFor(side, skin, burn, false);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(p);
    mesh.quaternion.copy(q);
    mesh.userData.detachedFrame = this.ctx.time.frame;
    this.ctx.render.scene.add(mesh);
    const k = Math.sqrt(RagTuning.gravityScale);
    const vx = v.x * k, vy = v.y * k, vz = v.z * k;
    const fast = vx * vx + vy * vy + vz * vz >= HALF_CCD_SPEED_SQ;
    _vec.x = rand(-spin, spin) * k;
    _vec.y = rand(-spin, spin) * k;
    _vec.z = rand(-spin, spin) * k;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(p.x, p.y, p.z)
        .setRotation(q)
        .setLinvel(vx, vy, vz)
        .setAngvel(_vec)
        .setGravityScale(RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(fast),
    );
    const collider = hullOrCuboid(R, side);
    world.createCollider(
      collider.setDensity(SliceTuning.density).setFriction(0.7).setRestitution(0.05)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
      body,
    );
    const half = new Half(mesh, side);
    half.born = this.ctx.time.elapsed;
    half.shared = true;
    half.body = body;
    half.ccd = fast;
    half.burn = burn;
    // A piece of a burnt body is cooked through: it sprays, trails and pools nothing. Nor does a machine's (`throwWreck`).
    if (half.dry || cap) half.pooled = true;
    else {
      half.emitter = this.ctx.fx.attachEmitter(mesh, 'stumpSpray', side.capCenter, 2.5) ?? null;
      half.ribbon = this.trail?.open(half) ?? null;
    }
    this.halves.push(half);
    this.enforce();
    return half;
  }

  /** A piece torn off by a scene, skinned and posed already: a ragdoll corpse from here on, like any cut half. */
  adoptTorn(t: TornPiece, motion: Float32Array): void {
    t.root.updateWorldMatrix(true, true);
    const at = t.bones[t.anchor]!;
    const origin = new THREE.Vector3().setFromMatrixPosition(at.matrixWorld);
    const r = 0.12;
    const side: CutSide = {
      geometry: t.geometry, origin,
      capCenter: at.localToWorld(t.wound.clone()).sub(origin),
      capNormal: t.facing.clone().transformDirection(at.matrixWorld),
      hull: new Float32Array([r, r, r, -r, -r, r, -r, r, -r, r, -r, -r]),
      min: new THREE.Vector3(-r, -r, -r), max: new THREE.Vector3(r, r, r), capArea: 0.3,
    };
    const h = this.throwPiece(side, t.skin, origin, _qIdentity, new THREE.Vector3().fromArray(motion, t.anchor * SEED_STRIDE), 0);
    h.shared = false;
    h.ragPrep = {
      rig: t.rig, chainRoot: 0, anchorBone: t.anchor, mask: t.mask, bodyCount: t.mask.length,
      localPos: t.bones.map(b => b.position), localQuat: t.bones.map(b => b.quaternion),
      parentRootWorld: t.root.matrixWorld, boneInverses: t.skeleton.boneInverses,
      skin: t.skin, buckleLegs: false, isUpper: false, scale: 1, seed: 0, motion,
    };
    this.handoffToRag(h);
    // Same bones, same wounds: only the texture is new.
    if (h.skeleton) (h.skeleton.boneMatrices as Float32Array).set(t.skeleton.boneMatrices as Float32Array);
    t.root.removeFromParent();
    t.skeleton.dispose();
  }

  /**
   * Draws one piece out of sight for a frame, so the programs a cut piece is drawn with (the skin's unskinned variant, the
   * cut face, the cavity backside lining, and the internal anatomy & skull lining materials) compile at load and not on the first slice.
   */
  private warmedInsides = false;

  warm(side: CutSide, skin: THREE.Material): void {
    // And the burning copies (sear.ts), so the energy blade's first cut does not compile them mid-swing.
    const burn = sear(skin, this.cap(), _up, side.capCenter, this.cavityWall());
    const meshes: { mesh: THREE.Mesh; disposeGeo?: THREE.BufferGeometry; isBurn?: boolean }[] = [
      { mesh: this.meshFor(side, skin, 0) },
      { mesh: new THREE.Mesh(side.geometry, burn.materials), isBurn: true },
    ];
    const wet = this.seamBleed.warmSkin(skin);
    meshes.push({ mesh: this.meshFor(side, wet, 0) });
    if (!this.warmedInsides) {
      this.warmedInsides = true;
      const makeDummy = () => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0]), 3));
        g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
        g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1]), 2));
        g.setAttribute('color', new THREE.BufferAttribute(new Float32Array([1, 1, 1, 1, 1, 1, 1, 1, 1]), 3));
        g.setIndex([0, 1, 2]);
        return g;
      };
      const addWarmMat = (mat: THREE.Material) => {
        const g = makeDummy();
        const m = new THREE.InstancedMesh(g, mat, 1);
        m.setMatrixAt(0, IDENTITY);
        m.setColorAt(0, burnTint(_tint, 0, 0, 0));
        meshes.push({ mesh: m, disposeGeo: g });
      };
      const inside = [this.cavityWall(), this.interiorMat(), this.interiorFrontMat(), this.skullInnerMat()];
      if (SliceTuning.insides) for (const mat of inside) addWarmMat(mat);
      if (SliceTuning.ragdoll) {
        // When the pieces part they switch from instanced to skinned drawing. Both variants
        // must see the world lights and HDR target, including the cut-seam blood shader.
        const g = makeDummy();
        g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(12), 4));
        g.setAttribute('skinWeight', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4));
        const mats = [wet, this.cap(), ...inside];
        mats.forEach((_, i) => g.addGroup(0, 3, i));
        const rag = new THREE.SkinnedMesh(g, mats);
        const bone = new THREE.Bone();
        rag.add(bone);
        rag.bind(new THREE.Skeleton([bone]));
        meshes.push({ mesh: rag, disposeGeo: g });
      }
    }
    for (const item of meshes) {
      const { mesh, disposeGeo, isBurn } = item;
      mesh.position.y = -500;
      mesh.frustumCulled = false;
      mesh.onAfterRender = () => {
        mesh.onAfterRender = () => {};
        queueMicrotask(() => {
          mesh.removeFromParent();
          (mesh as Partial<THREE.InstancedMesh>).dispose?.();
          if (mesh instanceof THREE.SkinnedMesh) mesh.skeleton.dispose();
          disposeGeo?.dispose();
          if (isBurn) for (const m of burn.materials) m.dispose();
        });
      };
      this.ctx.render.scene.add(mesh);
    }
  }

  /** Compiles the machine wreck hull-cap shader at load so the first machine kill has no shader stall. */
  warmWreck(side: CutSide, skin: THREE.Material): void {
    const mesh = new THREE.Mesh(side.geometry, [skin, this.wreckCap()]);
    mesh.position.y = -500;
    mesh.frustumCulled = false;
    mesh.onAfterRender = () => {
      mesh.onAfterRender = () => {};
      queueMicrotask(() => {
        mesh.removeFromParent();
      });
    };
    this.ctx.render.scene.add(mesh);
  }

  /** Asked whether a piece could be seen from the camera (mess.ts). Left unset, every piece counts as in sight. */
  inView: ((at: THREE.Vector3, radius: number) => boolean) | null = null;

  private enforce(): void {
    let live = 0;
    for (const h of this.halves) if (h.sinking < 0 && h.vapor < 0) live++;
    const now = this.ctx.time.elapsed;
    // Out of sight first, and those go at once: there is nothing to watch.
    if (this.inView) {
      for (let i = 0; i < this.halves.length && live > SliceTuning.maxHalves; i++) {
        const h = this.halves[i]!;
        const moving = h.body !== null || (h.rag !== null && h.rag.active);
        const pos = h.rag ? h.rag.center : h.mesh.position;
        if (h.sinking >= 0 || h.vapor >= 0 || moving || this.inView(pos, 1)) continue;
        this.remove(h);
        this.halves.splice(i--, 1);
        live--;
      }
    }
    for (let i = 0; i < this.halves.length && live > SliceTuning.maxHalves; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      if (h.still && h.releaseAt > 0 && live <= SliceTuning.hardCap) continue;
      if (now - h.born < SliceTuning.minShown && live <= SliceTuning.hardCap) break;
      this.sink(h);
      live--;
    }
  }

  private suppressSiblingPair(a: Half, b: Half, until: number): void {
    const bodyA = a.body;
    const bodyB = b.body;
    if (!bodyA || !bodyB || bodyA === bodyB || a.peel || b.peel) return;
    const ha = bodyA.handle;
    const hb = bodyB.handle;
    for (let i = 0; i < this.siblingJoints.length; i++) {
      const e = this.siblingJoints[i]!;
      if ((e.handleA === ha && e.handleB === hb) || (e.handleA === hb && e.handleB === ha)) {
        if (until > e.until) e.until = until;
        return;
      }
    }
    const { R, world } = this.ctx.physics;
    const joint = world.createImpulseJoint(
      R.JointData.generic(_zero, _zero, _yAxis, 0 as RAPIER.JointAxesMask),
      bodyA,
      bodyB,
      false,
    );
    joint.setContactsEnabled(false);
    this.siblingJoints.push({ joint, handleA: ha, handleB: hb, until });
  }

  private suppressSiblingGroup(pieces: readonly Half[], duration = 0.18): void {
    const n = pieces.length;
    if (n < 2) return;
    const until = this.ctx.time.elapsed + duration;
    const pad = 0.04;
    for (let i = 0; i < n; i++) {
      const a = pieces[i]!;
      if (!a.body || a.peel) continue;
      const ao = a.side.origin;
      for (let j = i + 1; j < n; j++) {
        const b = pieces[j]!;
        if (!b.body || b.peel) continue;
        if (n > 4) {
          const bo = b.side.origin;
          if (
            ao.x + a.side.max.x + pad < bo.x + b.side.min.x || bo.x + b.side.max.x + pad < ao.x + a.side.min.x ||
            ao.y + a.side.max.y + pad < bo.y + b.side.min.y || bo.y + b.side.max.y + pad < ao.y + a.side.min.y ||
            ao.z + a.side.max.z + pad < bo.z + b.side.min.z || bo.z + b.side.max.z + pad < ao.z + a.side.min.z
          ) continue;
        }
        this.suppressSiblingPair(a, b, until);
      }
    }
  }

  private pruneSiblingJoints(now: number): void {
    const list = this.siblingJoints;
    if (list.length === 0) return;
    const world = this.ctx.physics.world;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i]!;
      if (now < entry.until && entry.joint.isValid()) continue;
      if (entry.joint.isValid()) world.removeImpulseJoint(entry.joint, false);
      list[i] = list[list.length - 1]!;
      list.pop();
    }
  }

  private clearSiblingJointsFor(body: RAPIER.RigidBody): void {
    const list = this.siblingJoints;
    if (list.length === 0) return;
    const world = this.ctx.physics.world;
    const handle = body.handle;
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i]!;
      if (entry.handleA !== handle && entry.handleB !== handle) continue;
      if (entry.joint.isValid()) world.removeImpulseJoint(entry.joint, false);
      list[i] = list[list.length - 1]!;
      list.pop();
    }
  }

  /** Budget eviction and the simulation deadline can both arrive in midair. */
  private settle(h: Half): void {
    const floating = !h.pins.length && !h.peel && h.releaseAt === 0 && h.vapor < 0 && (h.rag
      ? !h.rag.parts.some(p => supported(this.ctx.physics, p.p, 0.55))
      : !supported(this.ctx.physics, h.mesh.position, h.side.min.distanceTo(h.side.max) * 0.5 + 0.12));
    if (floating) {
      h.pooled = true;
      this.sink(h);
    } else this.freeze(h);
  }

  private sink(h: Half): void {
    this.freeze(h);
    this.onDrop?.(h.mesh);
    if (h.ragRoot) this.onDrop?.(h.ragRoot);
    h.root.matrixAutoUpdate = true;
    h.sinking = this.ctx.time.elapsed;
  }

  private freeze(h: Half): void {
    // A peel's joints go before its body does: the world would drop them with the body, leaving the handles dangling.
    if (h.peel) this.dissolve(h.peel);
    if (h.limbs) this.dropLimbs(h);
    h.ragAt = 0;
    h.ragPrep = null;
    if (h.rag) {
      if (h.rag.active) h.rag.freeze(true);
      if (h.skinMesh) h.skinMesh.castShadow = false;
      h.emitter?.stop();
      h.emitter = null;
      if (!h.pooled) {
        h.pooled = true;
        this.blood.pool(h.rag.center, rand(1.1, 1.7), 3.5);
      }
      return;
    }
    if (h.body) {
      this.clearSiblingJointsFor(h.body);
      this.ctx.physics.world.removeRigidBody(h.body);
    }
    h.body = null;
    h.ccd = false;
    // At rest it lies in its own pool and casts no shadow of its own, as a settled body and a limb at rest do not: with
    // one, twenty-eight pieces were 110 draws.
    h.mesh.castShadow = false;
    h.mesh.matrixAutoUpdate = false;
    h.mesh.updateMatrix();
    h.emitter?.stop();
    h.emitter = null;
    if (!h.pooled) {
      h.pooled = true;
      this.blood.pool(h.mesh.position, rand(1.1, 1.7), 3.5);
    }
  }

  /** Joint damping and cone/twist limits for all active ragdolled sliced halves. Called every physics substep. */
  preStep(dt: number): void {
    for (let i = 0; i < this.halves.length; i++) {
      const rag = this.halves[i]!.rag;
      if (rag && rag.active) rag.preStep(dt);
    }
  }

  private nextEnforce = 0;

  update(dt: number): void {
    const now = this.ctx.time.elapsed;
    if (this.siblingJoints.length > 0) this.pruneSiblingJoints(now);
    if (this.halves.length > 0) tickCutBleed(now);
    if (this.jobs.length > 0 || this.peelJobs.length > 0 || this.cleaveJob) this.stepJobs(now);
    this.cleave?.tick();
    // Drive HeldSlice 3-beat anime timing (Beat 2 pre-separation spray+hiss -> Beat 3 release -> brief follow-through).
    for (let i = this.held.length - 1; i >= 0; i--) {
      const held = this.held[i]!;
      const hasLive = held.halves.some(h => h.sinking < 0 && h.body !== null);
      if (!held.released && !hasLive) {
        this.disposeHeldSeams(held);
        this.held.splice(i, 1);
        continue;
      }
      if (!held.externalHold && !held.sprayFired && now >= held.sprayAt) {
        this.fireHeldSpray(held, now);
      }
      if (!held.externalHold && !held.released && now >= held.releaseAt) {
        if (!held.sprayFired) this.fireHeldSpray(held, now, true);
        this.releaseHeldSlice(held, now);
      }
      if (held.released) {
        if (!held.postSprayFired && now >= held.postSprayAt) {
          held.postSprayFired = true;
          if (held.fxKind === 'blood') {
            const k = held.cuts.length > 1 ? 0.35 : 0.45;
            for (let ci = 0; ci < held.cuts.length; ci++) {
              const c = held.cuts[ci]!;
              this.ctx.fx.sliceSeamSpray?.(c.segments, c.normal, held.fxKind, k);
            }
          }
          this.held.splice(i, 1);
        } else if (held.postSprayFired) {
          this.held.splice(i, 1);
        }
      }
    }
    // Pieces kept past the cap while they were fresh go once they have been seen.
    if (now >= this.nextEnforce) {
      this.nextEnforce = now + 0.5;
      this.enforce();
    }
    const t = SliceTuning;
    // Landings are heard as they would be at full gravity: slower under the dial by its square root, like a body's.
    const heard = 1 / Math.sqrt(RagTuning.gravityScale);
    for (let i = this.halves.length - 1; i >= 0; i--) {
      const h = this.halves[i]!;
      if (h.sinking >= 0) {
        const k = (now - h.sinking) / t.sinkSeconds;
        if (k >= 1) {
          this.remove(h);
          this.halves.splice(i, 1);
        } else {
          if (h.ragRoot) {
            h.ragRoot.position.y -= dt * 0.5;
            h.ragRoot.updateMatrixWorld(true);
            if (h.fireProxy) {
              h.fireProxy.position.y -= dt * 0.5;
              h.fireProxy.updateMatrixWorld(true);
            }
          } else {
            h.mesh.position.y -= dt * 0.5;
          }
        }
        continue;
      }
      if (h.vapor >= 0 && this.burnAway(h, now)) {
        this.remove(h);
        this.halves.splice(i, 1);
        continue;
      }
      if (h.rag) {
        if (!h.rag.active) continue;
        h.rag.drive();
        h.rag.measure(dt, t.calmSpeed, t.calmSpin);
        h.p.copy(h.rag.center);
        this.syncFireProxy(h);
        if (h.ribbon && h.rag.parts.length > 0) {
          const rv = h.rag.parts[0]!.v;
          const limit = h.trailUntil > 0 ? h.trailUntil : h.born + TrailTuning.seconds;
          if (rv.lengthSq() > TrailTuning.minSpeed * TrailTuning.minSpeed && now < limit) {
            this.trail!.feed(h.ribbon, h, h.p, rv);
          }
        }
        const vecSpeed = h.rag.mass > 0 ? h.rag.thudVector / h.rag.mass : 0;
        if (!h.scrap && vecSpeed > 0.8) {
          h.nextThud = this.impacts.land('body', vecSpeed * heard, h.rag.massSpeed * heard, h.p, h.nextThud);
        }
        if (h.flurryPiece && !h.flurryLanded && h.age >= 0.04) {
          const rv = h.rag.parts.length > 0 ? h.rag.parts[0]!.v : h.v;
          this.checkFlurryLanding(h, rv, vecSpeed);
        }
        h.age += dt;
        if (h.rag.calm > t.ragSettle || h.age > t.maxRagSimTime) this.settle(h);
        continue;
      }
      const body = h.body;
      if (!body) continue;
      if (h.releaseAt > 0 && now >= h.releaseAt) {
        h.releaseAt = 0;
        this.firePlateBursts(h);
        h.markSplit(now);
        if (h.still) {
          h.still = false;
          body.setBodyType(this.ctx.physics.R.RigidBodyType.Dynamic, true);
        }
        if (h.sliceGroup > 0 && !h.peel) {
          const until = now + h.suppressRigidFor;
          for (let j = 0; j < this.halves.length; j++) {
            const sib = this.halves[j]!;
            if (sib !== h && sib.sliceGroup === h.sliceGroup && sib.body && !sib.peel) {
              this.suppressSiblingPair(h, sib, until);
            }
          }
        }
        // Halves of a body fall the way a body does, on the tempo dial.
        body.setGravityScale(RagTuning.gravityScale, true);
        body.setLinvel(h.slide, true);
        if (h.spin.lengthSq() > 0) body.setAngvel(h.spin, true);
        if (h.limbs) this.releaseLimbs(h);
        if (h.artery) this.startArtery(h);
        else if (!h.emitter && !h.scrap && !h.dry && h.vapor < 0) {
          h.emitter = this.ctx.fx.attachEmitter(h.mesh, 'stumpSpray', h.side.capCenter, 3.2) ?? null;
        } else if (!h.emitter && h.scrap) {
          h.emitter = this.ctx.fx.attachEmitter(h.mesh, 'sparkTrail', h.side.capCenter, 2.2) ?? null;
        }
        if (h.spill && !h.spill.fired) {
          h.spill.fired = true;
          this.onSpill?.(h.spill.event);
        }
        h.spill = null;
        // A peel's tops stay on their hinge (motors and their own limp arms): never handed to a ragdoll. Its base (his hips
        // and legs) is, once the tops have mostly folded open (`PeelTuning.stand`), the tops' hinges going with it on his
        // pelvis (`hub`).
        const base = h.peel !== null && h.peel.base === h;
        if (h.ragPrep && (!h.peel || base) && t.ragdoll && (base || this.ragCount < t.maxRagHalves)) {
          h.ragAt = now + (base ? PeelTuning.stand : t.slideSeconds);
        } else {
          h.ragPrep = null;
        }
      }
      if (h.ragAt > 0 && now >= h.ragAt) {
        if (h.flurryPiece && h.speed >= CCD_ON) {
          // Keep high-speed flurry pieces on single-body Rapier CCD through wall/floor impact so
          // newly spawned child bone capsules cannot start across a thin wall; hand off once slowed.
        } else {
          h.ragAt = 0;
          if (h.peel && h.peel.base !== h) h.ragPrep = null;
          else {
            this.handoffToRag(h);
            continue;
          }
        }
      }
      body.translation(h.p);
      body.rotation(h.q);
      body.linvel(h.v);
      if (h.flurryPiece && h.releaseAt === 0) {
        this.dampFlurryFloorBounce(h, body);
      }
      const speed = h.v.length();
      if (h.ccd && h.releaseAt === 0 && speed < HALF_CCD_SPEED) {
        body.enableCcd(false);
        h.ccd = false;
      }
      const speedDrop = h.speed - speed;
      if (!h.scrap) h.nextThud = this.impacts.land('body', speedDrop * heard, h.speed * heard, h.p, h.nextThud);
      if (h.flurryPiece && !h.flurryLanded && h.releaseAt === 0 && h.age >= 0.04) {
        this.checkFlurryLanding(h, h.v, speedDrop);
      }
      h.flurryPrevVy = h.v.y;
      h.speed = speed;
      // From its torn face, which is where a piece of a trunk bleeds.
      if (h.ribbon) {
        const limit = h.trailUntil > 0 ? h.trailUntil : h.born + TrailTuning.seconds;
        if (speed > TrailTuning.minSpeed && now < limit) {
          this.trail!.feed(h.ribbon, h, _v.copy(h.side.capCenter).applyQuaternion(h.q).add(h.p), h.v);
        }
      }
      h.mesh.position.copy(h.p);
      h.mesh.quaternion.copy(h.q);
      if (h.limbs) this.bendLimbs(h);
      h.age += dt;
      if (h.v.lengthSq() < t.calmSpeed * t.calmSpeed && h.releaseAt === 0) h.calm += dt;
      else h.calm = 0;
      // A burning half floats until it is gone.
      // A peel's pieces are frozen together, once all of them lie calm: the base frozen first would let the tops go.
      if (h.vapor < 0 && h.ragAt === 0 && (h.calm > t.settle || h.age > t.maxSimTime) && (!h.peel || h.age > t.maxSimTime || this.peelCalm(h.peel, t.settle))) this.settle(h);
    }
    this.strands.update(this.ctx.render.scene, dt);
    this.seamBleed.update(dt);
  }

  /**
   * Cuts flat-concrete bounce height on high-speed Knee Flurry pieces so they tumble and skid low
   * (<= 1.5 m above flat ground) instead of vaulting 5-19 m into the air from cuboid corner-friction
   * impulses at 150 m/s. Leaves the regular flying knee body completely untouched.
   */
  private dampFlurryFloorBounce(h: Half, body: RAPIER.RigidBody): void {
    // Only act when vertical velocity jumped upward (contact impulse) or the piece is already
    // skidding on the ground with excess upward velocity. Freefall only decreases v.y.
    const floorImpulse = h.v.y > h.flurryPrevVy + 0.4;
    if (!floorImpulse && !(h.flurryLanded && h.v.y > FLURRY_MAX_BOUNCE_VY)) return;
    if (h.v.y <= 0.1) return;

    const physics = this.ctx.physics;
    let floorY = Number.NaN;
    let isFlat = false;
    if (physics?.raycastInto) {
      _o.set(h.p.x, h.p.y + 0.4, h.p.z);
      if (physics.raycastInto(_o, _flurryDown, 2.8, CG.World, _flurryHit)) {
        floorY = _flurryHit.point.y;
        isFlat = _flurryHit.normal.y >= 0.85;
      }
    }
    if (!isFlat) {
      const gh = this.ctx.world?.nav?.groundHeight?.(h.p.x, h.p.y + 0.4, h.p.z);
      if (gh !== undefined && Number.isFinite(gh) && h.p.y <= gh + 1.5) {
        floorY = gh;
        isFlat = true;
      }
    }
    if (!isFlat || !Number.isFinite(floorY)) return;
    const heightAboveFloor = h.p.y - floorY;
    if (heightAboveFloor > 2.2) return;

    // Cap upward rebound so rise stays <= ~0.13 m (total height well under 1.5 m).
    // If a single-step corner kick already pushed the piece above 1.0 m, zero further climb.
    const maxVy = heightAboveFloor > 1.0
      ? 0
      : Math.min(FLURRY_MAX_BOUNCE_VY, Math.max(0.15, h.v.y * 0.1));
    if (h.v.y > maxVy) {
      h.v.y = maxVy;
      body.setLinvel(h.v, true);
    }

    // Cap extreme corner-impact spin so tumbling stays lively without catapulting the next corner.
    body.angvel(h.w);
    const wSq = h.w.lengthSq();
    if (wSq > 22 * 22) {
      h.w.multiplyScalar(22 / Math.sqrt(wSq));
      body.setAngvel(h.w, true);
    }
  }

  /** Fires a floor splash and growing blood pool on the first ground contact of a flying Knee Flurry piece. */
  private checkFlurryLanding(h: Half, vel: THREE.Vector3, speedDrop: number): void {
    const gh = this.ctx.world?.nav?.groundHeight?.(h.p.x, h.p.y + 0.25, h.p.z);
    const floorY = gh !== undefined && Number.isFinite(gh) ? gh : 0;
    if (h.p.y > floorY + 0.45) return;
    if (speedDrop <= 1.5 && vel.y <= -1.0 && h.p.y > floorY + 0.26) return;
    h.flurryLanded = true;
    if (h.scrap || h.dry || h.vapor >= 0) return;
    const allowed = this.ctx.fx.flurryPieceLand?.(h.p, vel, floorY) ?? true;
    if (allowed && !h.pooled) {
      h.pooled = true;
      this.blood.pool(h.p, rand(1.0, 1.5), 2.2);
    }
  }

  /** One frame of a half burning away (`SliceTuning.vapor`). True when it is ash, and should go. */
  private burnAway(h: Half, now: number): boolean {
    const v = SliceTuning.vapor;
    const k = (now - h.vapor) / h.vaporFor;
    const { fx } = this.ctx;
    const at = _v.copy(h.side.capCenter).applyQuaternion(h.mesh.quaternion).add(h.mesh.position);
    if (k >= 1) {
      fx.embers(at, 5, 0.4);
      fx.sparks(at, _up, 4, 0xffb060);
      return true;
    }
    h.sear!.k.value = k;
    // Its shadow would stay whole while it burns: none once it starts to go.
    if (k > 0.2) {
      h.mesh.castShadow = false;
      if (h.plates) for (const ap of h.plates) ap.mesh.castShadow = false;
    }
    const body = h.body;
    if (!h.lifted && k >= v.lift && body && h.releaseAt === 0) {
      h.lifted = true;
      body.setGravityScale(v.gravity, true);
      body.setLinearDamping(v.drag);
      body.linvel(h.v);
      _vec.x = h.v.x * 0.3;
      _vec.y = Math.max(h.v.y, 0) + v.rise * rand(0.8, 1.2);
      _vec.z = h.v.z * 0.3;
      body.setLinvel(_vec, true);
    }
    // A cut body is several pieces at once: a few embers a piece, not a body's worth each.
    if (now >= h.ashAt) {
      h.ashAt = now + v.ashEvery;
      fx.embers(at, 1, 0.2);
      fx.sparks(at, _up, 1, k < 0.5 ? 0xffc080 : 0x9fe0ff);
    }
    return false;
  }

  private remove(h: Half): void {
    this.strands.remove(h);
    this.seamBleed.removeHalf(h);
    this.onRemove?.(h);
    // A peel's joints and its loose arms go before its body does: the world would drop them with the body, leaving the
    // handles dangling (removal no longer runs through `freeze`).
    if (h.peel) this.dissolve(h.peel);
    if (h.limbs) this.dropLimbs(h);
    h.ragAt = 0;
    h.ragPrep = null;
    this.onDrop?.(h.mesh);
    if (h.ragRoot) this.onDrop?.(h.ragRoot);
    if (h.spill) {
      h.spill.fired = true;
      h.spill = null;
    }
    if (h.rag) {
      h.rag.destroy();
      h.rag = null;
    } else if (h.body) {
      this.clearSiblingJointsFor(h.body);
      this.ctx.physics.world.removeRigidBody(h.body);
      h.body = null;
    }
    h.emitter?.stop();
    h.emitter = null;
    if (h.hipsInterior) {
      h.hipsInterior.removeFromParent();
      h.hipsInterior.geometry.dispose();
      h.hipsInterior.dispose();
      h.hipsInterior = null;
    }
    if (h.interiorSkin) {
      h.interiorSkin.removeFromParent();
      h.interiorSkin.geometry.dispose();
      h.interiorSkin = null;
    }
    if (h.skinMesh) {
      h.skinMesh.removeFromParent();
      h.skinMesh = null;
    }
    if (h.skeleton) {
      h.skeleton.boneTexture?.dispose();
      h.skeleton.dispose();
      h.skeleton = null;
    }
    if (h.fireProxy) {
      h.fireProxy.removeFromParent();
      h.fireProxy = null;
    }
    if (h.ragRoot) {
      h.ragRoot.removeFromParent();
      h.ragRoot = null;
    }
    h.ragBones = null;
    if (h.interior) {
      h.interior.removeFromParent();
      h.interior.dispose();
      h.interior.geometry.dispose();
      h.interior = null;
    }
    if (h.plateBursts) {
      for (const b of h.plateBursts) b.mesh.removeFromParent();
      h.plateBursts = null;
    }
    if (h.plates) {
      for (const ap of h.plates) {
        ap.mesh.removeFromParent();
        if (ap.searMats) for (const m of ap.searMats) m.dispose();
        if (ap.ownGeometry) ap.mesh.geometry.dispose();
      }
      h.plates = null;
    }
    if (h.mesh.parent) {
      h.mesh.removeFromParent();
      // An instanced mesh of one owns two GPU buffers (its matrix and its colour) that only its own dispose frees: left
      // out, every half and trunk piece ever made kept both (the leak soak: three buffers and three vertex arrays a kill).
      (h.mesh as Partial<THREE.InstancedMesh>).dispose?.();
    }
    if (h.sear) for (const m of h.sear.materials) m.dispose();
    if (!h.shared) h.side.geometry.dispose();
  }

  /**
   * Attaches live armour plates and worn helmets staged ahead of a slice (`GoreSystem.queueSlicePlates`), before
   * `char.release()` recycles the enemy's meshes:
   * - Crossed plates (`burst: true`) stay visibly seated on the held body until the earliest `releaseAt` (parting),
   *   then fire `onBurst(clone)` on that exact frame (or immediately when there is no hold).
   * - Uncrossed plates (`burst: false`) stay mounted on their owning piece (nearest vertices), tracking energy-blade
   *   sear dissolve, peel loose arms, and Phase 3 ragdoll bone handoff so they never vanish.
   */
  attachPlates(halves: readonly Half[], plates: readonly SlicePlate[]): void {
    if (halves.length === 0 || plates.length === 0) return;
    let burstHost: Half | null = null;
    for (let i = 0; i < halves.length; i++) {
      const h = halves[i]!;
      if (h.releaseAt > 0 && (!burstHost || h.releaseAt < burstHost.releaseAt)) burstHost = h;
    }
    for (let pi = 0; pi < plates.length; pi++) {
      const sp = plates[pi]!;
      sp.mesh.updateWorldMatrix(true, false);
      if (!sp.mesh.geometry.boundingBox) sp.mesh.geometry.computeBoundingBox();
      const bb = sp.mesh.geometry.boundingBox;
      if (bb && !bb.isEmpty()) bb.getCenter(_v).applyMatrix4(sp.mesh.matrixWorld);
      else _v.setFromMatrixPosition(sp.mesh.matrixWorld);

      let owner: Half = halves[0]!;
      if (sp.burst && burstHost) {
        owner = burstHost;
      } else {
        let bestD2 = Infinity;
        for (let hi = 0; hi < halves.length; hi++) {
          const h = halves[hi]!;
          const pos = h.side.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
          if (!pos || pos.count === 0) continue;
          const lx = _v.x - h.side.origin.x;
          const ly = _v.y - h.side.origin.y;
          const lz = _v.z - h.side.origin.z;
          const stride = Math.max(1, Math.floor(pos.count / 300));
          for (let k = 0; k < pos.count; k += stride) {
            const dx = pos.getX(k) - lx;
            const dy = pos.getY(k) - ly;
            const dz = pos.getZ(k) - lz;
            const d2 = dx * dx + dy * dy + dz * dz;
            if (d2 < bestD2) {
              bestD2 = d2;
              owner = h;
            }
          }
        }
      }

      const clone = cloneGear(sp.mesh);
      // Original plate/prop meshes live off layer 0 for propBatcher; restore layer 0 so the main camera draws the clone.
      clone.layers.set(0);
      clone.visible = true;
      clone.castShadow = true;
      owner.mesh.updateMatrixWorld(true);
      _mBoneInv.copy(owner.mesh.matrixWorld).invert().multiply(sp.mesh.matrixWorld);
      _mBoneInv.decompose(clone.position, clone.quaternion, clone.scale);
      owner.mesh.add(clone);
      clone.updateMatrixWorld(true);

      if (sp.burst) {
        if (burstHost) {
          (burstHost.plateBursts ??= []).push({ mesh: clone, fire: sp.onBurst });
        } else {
          sp.onBurst?.(clone);
          clone.removeFromParent();
        }
        continue;
      }

      let searMats: THREE.Material[] | null = null;
      if (owner.sear) {
        if (Array.isArray(clone.material)) {
          searMats = clone.material.map(m => searWith(m, owner.sear!.k));
          clone.material = searMats;
        } else if (clone.material) {
          const mat = searWith(clone.material, owner.sear.k);
          clone.material = mat;
          searMats = [mat];
        }
      }

      let limbBind: PlateLimbBind | null = null;
      if (owner.limbs) {
        const left = sp.bone === HB.upperArmL || sp.bone === HB.foreArmL || sp.bone === HB.handL;
        const right = sp.bone === HB.upperArmR || sp.bone === HB.foreArmR || sp.bone === HB.handR;
        if (left || right) {
          const limb = owner.limbs.find(l => l.rest.side === (left ? 0 : 1));
          if (limb) {
            const upper = sp.bone === HB.upperArmL || sp.bone === HB.upperArmR;
            const localPos = new THREE.Vector3();
            const localQuat = new THREE.Quaternion();
            const localScale = new THREE.Vector3();
            sp.mesh.matrixWorld.decompose(localPos, localQuat, localScale);
            localPos.sub(upper ? limb.cu : limb.cf);
            limbBind = { body: upper ? limb.upper : limb.fore, localPos, localQuat, localScale };
          }
        }
      }

      (owner.plates ??= []).push({ mesh: clone, bone: sp.bone, searMats, limbBind });
    }
  }

  /** Fires all deferred plate/helmet bursts queued on `h` at the moment the pieces part. */
  private firePlateBursts(h: Half): void {
    if (!h.plateBursts) return;
    const bursts = h.plateBursts;
    h.plateBursts = null;
    h.mesh.updateMatrixWorld(true);
    for (let i = 0; i < bursts.length; i++) {
      const b = bursts[i]!;
      b.mesh.updateMatrixWorld(true);
      b.fire?.(b.mesh);
      b.mesh.removeFromParent();
    }
  }

  /** Ray against each half's local bounding box (or live ragdoll bone spheres once handed off to `Rag`). */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, point: THREE.Vector3, normal: THREE.Vector3): Half | null {
    let best = maxDist;
    let found: Half | null = null;
    for (let i = 0; i < this.halves.length; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0) continue;
      if (h.rag && h.ragBones) {
        const mask = h.rag.build.mask;
        const defs = h.rag.source.rig.bones;
        for (let b = 0; b < mask.length; b++) {
          if (mask[b] !== 1) continue;
          const m = h.ragBones[b]!.matrixWorld.elements;
          const r = (defs[b]!.hit?.radius ?? 0.1) + 0.06;
          const t = raySphere(origin, dir, m[12]!, m[13]!, m[14]!, r);
          if (t >= 0 && t < best) {
            best = t;
            found = h;
          }
        }
        continue;
      }
      _inv.copy(h.mesh.quaternion).conjugate();
      _o.copy(origin).sub(h.mesh.position).applyQuaternion(_inv);
      _d.copy(dir).applyQuaternion(_inv);
      const t = slab(_o, _d, h.side.min, h.side.max);
      if (t >= 0 && t < best) {
        best = t;
        found = h;
      }
    }
    if (found) {
      this.lastDistance = best;
      point.copy(origin).addScaledVector(dir, best);
      normal.copy(dir).negate();
    }
    return found;
  }

  private wake(h: Half, ccd = false): void {
    if (h.sinking >= 0) return;
    if (h.rag) {
      if (h.rag.active) return;
      h.rag.wake();
      h.age = 0;
      h.calm = 0;
      if (h.skinMesh) h.skinMesh.castShadow = true;
      if (h.pins.length > 0 && h.rag.parts.length > 0) {
        const { R, world, anchorBody } = this.ctx.physics;
        for (const p of h.pins) {
          const part = (p.bone !== undefined ? h.rag.parts.find(pt => pt.bone === p.bone) : undefined) ?? h.rag.parts[0]!;
          const joint = world.createImpulseJoint(R.JointData.spherical(p.local, p.anchor), part.body, anchorBody, true);
          joint.setContactsEnabled(false);
        }
      }
      return;
    }
    if (h.body) return;
    const { R, world } = this.ctx.physics;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(h.mesh.position.x, h.mesh.position.y, h.mesh.position.z)
        .setRotation(h.mesh.quaternion)
        .setGravityScale(RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(ccd),
    );
    const collider = hullOrCuboid(R, h.side);
    world.createCollider(
      collider.setDensity(SliceTuning.density).setFriction(0.7).setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll)),
      body,
    );
    h.body = body;
    h.ccd = ccd;
    h.age = 0;
    h.calm = 0;
    h.mesh.matrixAutoUpdate = true;
    h.mesh.castShadow = true;
    if (h.pins.length > 0) {
      const anchorBody = this.ctx.physics.anchorBody;
      for (const p of h.pins) {
        const joint = world.createImpulseJoint(R.JointData.spherical(p.local, p.anchor), body, anchorBody, true);
        joint.setContactsEnabled(false);
      }
    }
  }

  private nearestRagBone(rag: Rag, point: THREE.Vector3): number {
    let bestBone = rag.parts[0]?.bone ?? rag.build.chainRoot;
    let bestD2 = Infinity;
    for (let i = 0; i < rag.parts.length; i++) {
      const part = rag.parts[i]!;
      part.body.translation(part.p);
      const dx = part.p.x - point.x, dy = part.p.y - point.y, dz = part.p.z - point.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestBone = part.bone;
      }
    }
    return bestBone;
  }

  damage(handle: unknown, point: THREE.Vector3, impulse: THREE.Vector3): void {
    if (!(handle instanceof Half)) return;
    this.wake(handle, true);
    if (handle.rag) {
      if (handle.rag.parts.length > 0) {
        const bone = this.nearestRagBone(handle.rag, point);
        handle.rag.applyImpulse(bone, point, impulse);
      }
      return;
    }
    if (handle.body && !handle.ccd) {
      handle.body.enableCcd(true);
      handle.ccd = true;
    }
    handle.body?.applyImpulseAtPoint(impulse, point, true);
  }

  /** Every piece sinks away now: the floor is being cleared. */
  dismiss(): void {
    this.strands.clear();
    for (const held of this.held) this.disposeHeldSeams(held);
    this.held.length = 0;
    for (const h of this.halves) {
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      this.sink(h);
    }
  }

  /**
   * Someone walked into the pieces lying at `at`: each still one within `radius` wakes and is shoved along `vx, vz`, away
   * from whoever it was, a couple a call. Returns how many.
   */
  shove(at: THREE.Vector3, radius: number, vx: number, vz: number): number {
    let n = 0;
    const speed = Math.hypot(vx, vz);
    for (let i = 0; i < this.halves.length && n < 2; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      const p = h.rag ? h.rag.center : h.mesh.position;
      const dx = p.x - at.x;
      const dz = p.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + 0.25 || p.y < at.y - 0.4 || p.y > at.y + 1.6) continue;
      const closing = d > 1e-3 ? (vx * dx + vz * dz) / d : speed;
      if (closing <= 0.3) continue;
      const ux = d > 1e-3 ? dx / d : vx / (speed || 1);
      const uz = d > 1e-3 ? dz / d : vz / (speed || 1);
      if (h.rag) {
        if (!h.rag.active) {
          this.wake(h);
          n++;
        }
        const want = Math.min(4.5, 0.8 + closing * 0.5);
        const j = want * Math.max(1, h.rag.mass);
        h.rag.shove(_v.set(ux * j, j * 0.15, uz * j));
        continue;
      }
      if (!h.body) {
        this.wake(h);
        n++;
      }
      const body = h.body;
      if (!body) continue;
      // One way only, as for a body: speed away from the walker up to a ceiling, never taken off.
      const want = Math.min(4.5, 0.8 + closing * 0.5);
      const v = body.linvel(_lv as never) as unknown as { x: number; y: number; z: number };
      const have = v.x * ux + v.z * uz;
      if (have >= want) continue;
      const j = (want - have) * body.mass();
      body.applyImpulse(_v.set(ux * j, j * 0.2, uz * j), true);
    }
    return n;
  }

  /**
   * A body at rest whose capsules filled the box `lo`..`hi` has gone from under whatever lay on it: each piece at rest
   * there that is not on the floor's own level is woken, and falls. Returns how many.
   */
  unsettle(lo: THREE.Vector3, hi: THREE.Vector3): number {
    let n = 0;
    for (let i = 0; i < this.halves.length && n < 3; i++) {
      const h = this.halves[i]!;
      const active = h.rag ? h.rag.active : h.body !== null;
      if (active || h.sinking >= 0 || h.vapor >= 0) continue;
      const p = h.rag ? h.rag.center : h.mesh.position;
      if (p.x < lo.x - 0.3 || p.x > hi.x + 0.3 || p.z < lo.z - 0.3 || p.z > hi.z + 0.3 || p.y < lo.y || p.y > hi.y + 0.8) continue;
      this.wake(h);
      n++;
    }
    return n;
  }

  pin(handle: unknown, point: THREE.Vector3, anchor: THREE.Vector3): void {
    if (!(handle instanceof Half) || handle.vapor >= 0 || handle.sinking >= 0) return;
    this.wake(handle);
    const { R, world, anchorBody } = this.ctx.physics;
    if (handle.rag && handle.rag.parts.length > 0) {
      const bone = this.nearestRagBone(handle.rag, point);
      const part = handle.rag.parts.find(pt => pt.bone === bone) ?? handle.rag.parts[0]!;
      part.body.translation(part.p);
      part.body.rotation(part.q);
      const local = _v.copy(point).sub(part.p).applyQuaternion(_inv.copy(part.q).conjugate()).clone();
      const pinAnchor = anchor.clone();
      handle.pins.push({ local, anchor: pinAnchor, bone: part.bone });
      const joint = world.createImpulseJoint(R.JointData.spherical(local, pinAnchor), part.body, anchorBody, true);
      joint.setContactsEnabled(false);
      return;
    }
    const body = handle.body;
    if (!body) return;
    const local = _v.copy(point).sub(handle.mesh.position).applyQuaternion(_inv.copy(handle.mesh.quaternion).conjugate()).clone();
    const pinAnchor = anchor.clone();
    handle.pins.push({ local, anchor: pinAnchor });
    const joint = world.createImpulseJoint(R.JointData.spherical(local, pinAnchor), body, anchorBody, true);
    joint.setContactsEnabled(false);
  }

  clear(): void {
    this.strands.clear();
    const world = this.ctx.physics.world;
    for (let i = 0; i < this.siblingJoints.length; i++) {
      const j = this.siblingJoints[i]!.joint;
      if (j.isValid()) world.removeImpulseJoint(j, false);
    }
    this.siblingJoints.length = 0;
    for (const held of this.held) this.disposeHeldSeams(held);
    this.held.length = 0;
    this.lastHeld = null;
    for (const h of this.halves) this.remove(h);
    this.halves = [];
    this.nextEnforce = 0;
    // Every peel went with its pieces (`freeze`); none is left with joints in the world.
    for (const p of [...this.peels]) this.dissolve(p);
    this.lastPeel = null;
    for (const j of this.jobs) j.dispose();
    this.jobs.length = 0;
    for (const j of this.peelJobs) j.dispose();
    this.peelJobs.length = 0;
    this.cleaveJob?.dispose();
    this.cleaveJob = null;
    disposeSplits(this.cleaveSplits);
    this.cleave?.dispose();
    this.cleave = null;
    this.sliceFrame = -1;
    this.slicesThisFrame = 0;
    this.seamBleed.clear();
  }
}

/** Every bone's world matrix, sixteen floats a bone. */
function poseOf(char: CharacterInstance): Float32Array {
  char.root.updateMatrixWorld(true);
  const out = new Float32Array(char.bones.length * 16);
  for (let i = 0; i < char.bones.length; i++) char.bones[i]!.matrixWorld.toArray(out, i * 16);
  return out;
}

const _cleaveBox = new THREE.Box3();
const _cleavePlane = new THREE.Plane();
const _m0 = new THREE.Matrix4();
const _p0 = new THREE.Vector3();
const _p1 = new THREE.Vector3();

/**
 * The furthest his skin can have moved since `pose`, metres: for every bone, the points its hit capsule reaches (both ends,
 * out by its radius every way) and its children's joints, where they were and where they are now. A turn of the head
 * moves the face though the head's joint stays put; that counts.
 */
export function poseMoved(char: CharacterInstance, pose: Float32Array): number {
  char.root.updateMatrixWorld(true);
  if (pose.length !== char.bones.length * 16) return Infinity;
  const defs = char.rig.bones;
  let worst = 0;
  const test = (i: number, x: number, y: number, z: number): void => {
    _p0.set(x, y, z).applyMatrix4(_m0);
    _p1.set(x, y, z).applyMatrix4(char.bones[i]!.matrixWorld);
    worst = Math.max(worst, _p0.distanceTo(_p1));
  };
  for (let i = 0; i < char.bones.length; i++) {
    _m0.fromArray(pose, i * 16);
    test(i, 0, 0, 0);
    const hit = defs[i]?.hit;
    if (hit) {
      const r = hit.radius;
      for (const e of [hit.from, hit.to]) {
        test(i, e[0] + r, e[1], e[2]); test(i, e[0] - r, e[1], e[2]);
        test(i, e[0], e[1] + r, e[2]); test(i, e[0], e[1] - r, e[2]);
        test(i, e[0], e[1], e[2] + r); test(i, e[0], e[1], e[2] - r);
      }
    }
    for (let k = 0; k < defs.length; k++) {
      if (defs[k]!.parent !== i) continue;
      const o = defs[k]!.offset;
      test(i, o[0], o[1], o[2]);
    }
  }
  return worst;
}

/** Whether two lists of planes are the same cut: same count, and each pair's normals and offsets agree. */
export function samePlanes(a: readonly CutPlane[], b: readonly CutPlane[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const na = a[i]!.normal, nb = b[i]!.normal;
    const la = na.length() || 1, lb = nb.length() || 1;
    if (na.dot(nb) / (la * lb) < KatanaSlice.planeCos) return false;
    // How far each plane's point lies off the other plane.
    if (Math.abs(_v.copy(b[i]!.point).sub(a[i]!.point).dot(na) / la) > KatanaSlice.planeOffset) return false;
  }
  return true;
}

/** The longest side of a piece's box, metres. */
export function acrossOf(side: CutSide): number {
  return Math.max(side.max.x - side.min.x, side.max.y - side.min.y, side.max.z - side.min.z);
}

function boxVolume(side: CutSide): number {
  return (side.max.x - side.min.x) * (side.max.y - side.min.y) * (side.max.z - side.min.z);
}

/** The middle of his trunk: the spine on a man, else his root. */
function trunkMiddle(char: CharacterInstance, out: THREE.Vector3): THREE.Vector3 {
  const humanoid = char.rig.bones[HumanoidBone.spine]?.name === 'spine';
  return out.setFromMatrixPosition(char.bones[humanoid ? HumanoidBone.spine : 0]!.matrixWorld);
}

/**
 * `out` becomes a push of `speed` m/s straight out from `middle` through `at`, level: a piece below his trunk is pushed
 * aside, not into the floor. Never faster than `KatanaSlice.maxSpeed`.
 */
export function pushOut(out: THREE.Vector3, at: THREE.Vector3, middle: THREE.Vector3, speed: number): THREE.Vector3 {
  out.set(at.x - middle.x, 0, at.z - middle.z);
  if (out.lengthSq() < 1e-6) out.set(Math.random() - 0.5, 0, Math.random() - 0.5);
  if (out.lengthSq() < 1e-8) out.set(1, 0, 0);
  return out.normalize().multiplyScalar(Math.min(speed, KatanaSlice.maxSpeed));
}

function slab(o: THREE.Vector3, d: THREE.Vector3, min: THREE.Vector3, max: THREE.Vector3): number {
  let lo = 0;
  let hi = Infinity;
  for (const axis of ['x', 'y', 'z'] as const) {
    const inv = 1 / d[axis];
    let a = (min[axis] - o[axis]) * inv;
    let b = (max[axis] - o[axis]) * inv;
    if (a > b) [a, b] = [b, a];
    if (a > lo) lo = a;
    if (b < hi) hi = b;
    if (lo > hi) return -1;
  }
  return lo;
}
