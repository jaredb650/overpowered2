/**
 * Overgrowth-style gravity-driven surface blood walker & 3-tier bleeding emitter manager.
 *
 * Active bleeding wounds on flesh humanoids (humans AND husks; never machines) do three things together:
 *   1. Grow a seamless 3D soaking collar around the wound into the character's pooled UV blood layer.
 *   2. Spawn surface droplets that walk triangle-by-triangle down the live posed 3D mesh under world-space gravity,
 *      crossing UV seams cleanly and painting crisp trickling trails. When a character falls or crawls, old streaks stay
 *      locked to the body while new drips bend sideways toward the floor.
 *   3. Detach droplets into real falling world drops (`BloodField.drip` / `droplet`) when they reach a downward overhang,
 *      hem, or local minimum, feeding floor stains and pools.
 *
 * Tier 1 (flesh wound):   tight collar + slow short rivulets.
 * Tier 2 (mortal / heavy): wide creeping soak + multiple steady rivulets down the torso and legs.
 * Tier 3 (arterial spurt): heartbeat-pulsing `SpurtField` rope + fast drenching stain + clutching-hand damping & staining.
 */
import * as THREE from 'three';
import {
  BLOOD_MAP_LAYERS,
  BloodSurfacePool,
  type SoakShape,
  clampBarycentric,
  findNearestTri,
  findStepDownTri,
  triBarycentric,
  type BloodTier,
  type WalkMesh,
} from '../characters/anatomy/bloodSurface';
import type { CharacterInstance, Ctx } from '../core/contracts';
import { clamp, mulberry32, rand, SeededRandom } from '../core/math';
import { DevFlags } from '../core/devflags';
import { Gore12 } from '../core/gore12';
import { Gore6 } from '../core/gore6';
import type { BloodField } from './blood';
import type { ContactHost } from './wetPairs';
import { AirSweep, type CaughtTip, type ClearPath } from './airContact';
import { HumanoidBone as H } from '../characters/rig';
import { CastOff } from './castOff';
import { CutBleedTuning } from './cutBleed';
import { GearBlood, type BloodGearInfo, type GearSlot } from './gearBlood';
import type { PourField } from './pour';
import type { SpurtField } from './spurt';

export const SurfaceBloodTuning = {
  maxBodies: BLOOD_MAP_LAYERS,
  maxEmittersPerBody: 6,
  /** Hard global cap across all bleeding bodies combined. */
  maxEmittersTotal: 48,
  maxDroplets: 192,
  /** Maximum triangle crossings a single droplet may traverse in one frame. */
  maxCrossingsPerStep: 4,
  /** Dot(triNormal, bindGravity) past which a droplet hangs on an underside and detaches into the air. */
  overhangDot: 0.56,
  /** Minimum tangential gravity magnitude before a droplet slows and pools on a flat top surface. */
  flatFloor: 0.14,
  /** Seconds a stalled droplet pools before absorbing completely. */
  stallLife: 0.45,
  /** Minimum interval between floor-soak passes on the same crawling body. */
  soakInterval: 0.35,
  /** Clutching hand pressure multiplier on arterial jet speed. */
  clutchSpurtScale: 0.46,
  /** Clutching hand multiplier on surface droplet spawn rate (higher = slower interval). */
  clutchIntervalScale: 1.55,
  // Gore overhaul 2, blood from the wounds (`DevFlags.bloodFlow`).
  /** Bodies nearest the player that get walking streaks; the rest only soak (cheaper). */
  nearBodies: 6,
  /** Metres within which a body can be one of those. */
  nearRange: 32,
  /** Seconds between soak repaints on a near body and on a far one. */
  soakEvery: 0.45,
  farSoakEvery: 1.2,
  /** The most a soak spreads from one wound, metres (a man shot to pieces). */
  maxSoakRadius: 0.46,
  /** How much further a soak reaches downhill than across: near (streaks do the rest) and far (no streaks). */
  soakStretch: 0.9,
  farSoakStretch: 2.2,
  /** Walking streaks on one body at once. */
  bodyDrops: 28,
  /** Droplets step this many times a second (each step paints), so a layer changes at most this often. */
  walkHz: 30,
  /** Soak repaints a frame at most (the rest wait a frame): a big soak costs up to a millisecond to paint. */
  soaksPerFrame: 1,
  /** Layers uploaded to the GPU a frame at most (128 KB each). */
  uploadsPerFrame: 4,
  /** Volume a streak loses when a drop falls off a lip, and the reach it looks over the lip for cloth below to carry on. */
  lipDrip: 0.3,
  lipReach: 0.11,
  /** Seconds between drops a streak lets fall off one lip. */
  lipEvery: 0.4,
};

/** Seconds a dead body keeps bleeding from each tier of wound (`onDeath`), slowing as it goes. */
const DEAD_BLEED: Record<BloodTier, readonly [number, number]> = { 1: [8, 12], 2: [14, 22], 3: [18, 28] };
/** How much a new wound of each tier adds to the body's `bled` (0..1), and how much each second of its bleeding adds. */
const BLED_PER_WOUND: Record<BloodTier, number> = { 1: 0.045, 2: 0.1, 3: 0.2 };
const BLED_PER_SECOND: Record<BloodTier, number> = { 1: 0.0025, 2: 0.007, 3: 0.014 };

interface TierSpec {
  initRadius: number;
  maxRadius: number;
  growPerSec: number;
  dropEvery: readonly [number, number];
  dropSpeed: readonly [number, number];
  dropWidth: readonly [number, number];
  dropVolume: readonly [number, number];
  collarAmount: number;
  fresh: number;
  duration: readonly [number, number];
  spurtPower: number;
}

const TIERS: Record<BloodTier, TierSpec> = {
  1: {
    initRadius: 0.022,
    maxRadius: 0.056,
    growPerSec: 0.0045,
    dropEvery: [0.55, 0.95],
    dropSpeed: [0.14, 0.22],
    dropWidth: [1.15, 1.55],
    dropVolume: [0.52, 0.76],
    collarAmount: 0.72,
    fresh: 0.76,
    duration: [9, 14],
    spurtPower: 0,
  },
  2: {
    initRadius: 0.046,
    maxRadius: 0.145,
    growPerSec: 0.014,
    dropEvery: [0.22, 0.38],
    dropSpeed: [0.21, 0.34],
    dropWidth: [1.75, 2.45],
    dropVolume: [1.0, 1.38],
    collarAmount: 0.88,
    fresh: 0.92,
    duration: [15, 24],
    spurtPower: 0,
  },
  3: {
    initRadius: 0.068,
    maxRadius: 0.22,
    growPerSec: 0.022,
    dropEvery: [0.12, 0.22],
    dropSpeed: [0.28, 0.44],
    dropWidth: [2.1, 2.9],
    dropVolume: [1.2, 1.6],
    collarAmount: 0.98,
    fresh: 1.0,
    duration: [14, 24],
    spurtPower: 0.68,
  },
};

/**
 * Blood from the wounds (gore overhaul 2): slower, thinner, longer streaks, and a soak that keeps spreading while the wound
 * bleeds. Widths are blood-map texels (1.17 cm on a Trooper), a radius: the trail is about twice as wide where thick.
 */
const FLOW_TIERS: Record<BloodTier, TierSpec> = {
  1: {
    initRadius: 0.014,
    maxRadius: 0.06,
    growPerSec: 0.005,
    dropEvery: [0.70, 1.20],
    dropSpeed: [0.14, 0.22],
    dropWidth: [1.25, 1.65],
    dropVolume: [0.95, 1.25],
    collarAmount: 0.82,
    fresh: 0.88,
    duration: [10, 16],
    spurtPower: 0,
  },
  2: {
    initRadius: 0.022,
    maxRadius: 0.12,
    growPerSec: 0.009,
    dropEvery: [0.42, 0.72],
    dropSpeed: [0.18, 0.28],
    dropWidth: [1.50, 1.95],
    dropVolume: [1.35, 1.85],
    collarAmount: 0.92,
    fresh: 0.94,
    duration: [18, 28],
    spurtPower: 0,
  },
  3: {
    initRadius: 0.035,
    maxRadius: 0.2,
    growPerSec: 0.02,
    dropEvery: [0.22, 0.36],
    dropSpeed: [0.22, 0.34],
    dropWidth: [1.75, 2.25],
    dropVolume: [1.65, 2.25],
    collarAmount: 0.98,
    fresh: 1.0,
    duration: [16, 26],
    spurtPower: 0.68,
  },
};

const tiers = (): Record<BloodTier, TierSpec> => (DevFlags.bloodFlow ? FLOW_TIERS : TIERS);

export interface BleedWoundOptions {
  /** Rig bone index the wound lives on. */
  bone: number;
  /** World-space wound position. */
  point: THREE.Vector3;
  /** Outward direction for Tier 3 arterial spurts (optional; derived from bone center if omitted). */
  normal?: THREE.Vector3;
  /** 1 = flesh wound, 2 = mortal/heavy ooze, 3 = arterial spurt. */
  tier: BloodTier;
  /** Optional zone identifier (e.g. 'carotid', 'innerThigh', 'lung') for upgrade/clutch/dress targeting. */
  zone?: string;
  /** Override duration in seconds. */
  duration?: number;
  /** Override arterial spurt power multiplier (Tier 3 only). */
  spurtPower?: number;
  /** Set false to suppress the 3D hose spurt even on Tier 3 (e.g. when startStump already started one). */
  withSpurt?: boolean;
  /**
   * The soak round a new wound, as a share of its tier's (default 1): under 1 for a wound whose blood should read as streaks
   * running from it more than a stain round it (the katana's stab hole and gash).
   */
  soak?: number;
  /**
   * The farthest its soak may ever reach from the wound, metres (0 or absent: no limit of its own). A body that has bled a
   * lot does not spread it further, and the stain stays this tight however many wounds land near it: the katana's gash and
   * stab hole (owner, 2026-12-06: a broad soak over his chest hid the cuts). A plain wound landing on it lifts the limit.
   */
  soakMost?: number;
}

/** Structural view of `Character` internals needed by the surface walker without circular imports. */
interface SurfaceCharHost extends CharacterInstance {
  readonly epoch?: number;
  readonly a?: {
    readonly walkMesh: WalkMesh | null;
    readonly interior: THREE.BufferGeometry | null;
    readonly bindPositions: readonly THREE.Vector3[];
    readonly bloodPool: BloodSurfacePool;
  };
  isHidden?(boneIndex: number): boolean;
  setBloodMapLayer?(layer: number, active: number, soak: number): void;
}

/** A loose part can sample the shared atlas but never owns emitters. */
interface ContactPiece {
  readonly a?: SurfaceCharHost['a'];
  setBloodMapLayer?(layer: number): void;
}

interface BleedEmitter {
  active: boolean;
  bone: number;
  tri: number;
  bx: number;
  by: number;
  bz: number;
  tier: BloodTier;
  zone: string;
  soakRadius: number;
  maxRadius: number;
  /** `BleedWoundOptions.soakMost`: the soak never spreads past this (0: no limit of its own). */
  soakMost: number;
  growPerSec: number;
  collarAmount: number;
  fresh: number;
  started: number;
  ends: number;
  nextDrop: number;
  nextSoak: number;
  collarDone: boolean;
  held: boolean;
  spurtId: number;
  baseSpurtPower: number;
  /** The soak as last painted: its radius and which way was down (bind space of its bone). */
  paintedR: number;
  pgx: number;
  pgy: number;
  pgz: number;
}

interface BodyTrack {
  readonly motion: CastOff;
  active: boolean;
  char: SurfaceCharHost | null;
  mesh: WalkMesh | null;
  bindPositions: readonly THREE.Vector3[] | null;
  layer: number;
  soakLevel: number;
  lastSoakAt: number;
  nextDribbleAt: number;
  nextTouchAt: number;
  touchHand: number;
  touches: number;
  nextSquishAt: number;
  dead: boolean;
  /** 0..1: how much this body has bled (wounds and seconds of bleeding); spreads every soak on it further. */
  bled: number;
  /** One of the nearest few: it gets walking streaks. */
  near: boolean;
  sentLayer: number;
  sentActive: number;
  sentSoak: number;
  readonly emitters: BleedEmitter[];
  /** Separate kit over the body (a front plate with `userData.bloodGear`): blood painted under its face shows on it. */
  readonly gear: GearRef[];
  gearCount: number;
}

/** A piece of kit over a tracked body: its mesh on bone `bone`, its face, and its blood map once it has blood. */
interface GearRef {
  mesh: THREE.Mesh | null;
  bone: number;
  info: BloodGearInfo;
  slot: GearSlot | null;
  /** Bone space to the plate's own space, as it hangs now (recomputed each walk). */
  readonly inv: THREE.Matrix4;
}

/** Most pieces of kit a body's blood paints on. */
const MAX_GEAR = 2;

interface SurfaceDroplet {
  parcel?: GarmentDrop;
  active: boolean;
  bodyIdx: number;
  tier: BloodTier;
  tri: number;
  prevTri: number;
  b0: number;
  b1: number;
  b2: number;
  volume: number;
  speed: number;
  width: number;
  fresh: number;
  wobble: number;
  stuck: number;
  age: number;
  maxAge: number;
  detachedDropSize: number;
  /** Age at which it last let a drop fall off a lip. */
  dripAt: number;
  /** 1 while it runs under a plate's face (painted on the plate), else 0; and how many steps it ran on one. */
  onGear: number;
  gearSteps: number;
  /** Sword lines cross the actual plate separately, so their cloth trails stay on the cloth. */
  fromCut: boolean;
}

function makeEmitter(): BleedEmitter {
  return {
    active: false, bone: 0, tri: -1, bx: 0, by: 0, bz: 0,
    tier: 1, zone: '', soakRadius: 0, maxRadius: 0, soakMost: 0, growPerSec: 0,
    collarAmount: 0, fresh: 0, started: 0, ends: 0, nextDrop: 0, nextSoak: 0, collarDone: false,
    held: false, spurtId: -1, baseSpurtPower: 0, paintedR: 0, pgx: 0, pgy: -1, pgz: 0,
  };
}

function resetEmitter(em: BleedEmitter): void {
  em.active = false;
  em.bone = 0;
  em.tri = -1;
  em.bx = 0;
  em.by = 0;
  em.bz = 0;
  em.tier = 1;
  em.zone = '';
  em.soakRadius = 0;
  em.maxRadius = 0;
  em.soakMost = 0;
  em.growPerSec = 0;
  em.collarAmount = 0;
  em.fresh = 0;
  em.started = 0;
  em.ends = 0;
  em.nextDrop = 0;
  em.nextSoak = 0;
  em.collarDone = false;
  em.held = false;
  em.spurtId = -1;
  em.baseSpurtPower = 0;
  em.paintedR = 0;
  em.pgx = 0;
  em.pgy = -1;
  em.pgz = 0;
}

function makeBody(): BodyTrack {
  return {
    motion: new CastOff(),
    active: false, char: null, mesh: null, bindPositions: null,
    layer: -1, soakLevel: 0, lastSoakAt: -10, nextDribbleAt: 0, nextSquishAt: -10, dead: false, bled: 0, near: true,
    nextTouchAt: 0, touchHand: -1, touches: 0,
    sentLayer: -1, sentActive: -1, sentSoak: -1,
    emitters: Array.from({ length: SurfaceBloodTuning.maxEmittersPerBody }, makeEmitter),
    gear: Array.from({ length: MAX_GEAR }, () => ({ mesh: null, bone: 0, info: { w: 0, h: 0, depth: 0 }, slot: null, inv: new THREE.Matrix4() })),
    gearCount: 0,
  };
}

function makeDroplet(): SurfaceDroplet {
  return {
    active: false, bodyIdx: -1, tier: 1, tri: -1, prevTri: -1,
    b0: 0, b1: 0, b2: 0, volume: 0, speed: 0, width: 1.5, fresh: 1,
    wobble: 0, stuck: 0, age: 0, maxAge: 0, detachedDropSize: 1, dripAt: -1, onGear: 0, gearSteps: 0, fromCut: false,
  };
}

/** An incoming sheet has already paid for this drop. Borrow the normal
 * surface walker, but return the unspent portion to its existing flight. */
class GarmentDrop implements CaughtTip {
  readonly d = makeDroplet();
  readonly velocity = new THREE.Vector3();
  readonly position = new THREE.Vector3();
  private readonly last = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  private readonly local = new THREE.Vector3();
  private readonly face = new THREE.Vector3();
  private joint = -1;
  generation = 0;
  host: SurfaceCharHost | null = null;
  epoch?: number;
  ready = false;
  picked = 0;
  load = 0;
  get remaining(): number { return this.load * Math.max(0, this.d.volume); }

  constructor(private readonly walk: (p: GarmentDrop, dt: number) => void) { this.d.parcel = this; }

  start(host: SurfaceCharHost, idx: number, tri: number, u: number, v: number, w: number,
    point: THREE.Vector3, size: number): void {
    ++this.generation;
    this.joint = -1;
    this.host = host;
    this.epoch = host.epoch;
    this.ready = false;
    this.velocity.setScalar(0);
    this.position.copy(point);
    const d = this.d;
    d.active = true;
    d.bodyIdx = idx;
    d.tri = tri;
    d.prevTri = -1;
    d.b0 = u; d.b1 = v; d.b2 = w;
    d.volume = 1;
    d.speed = 0.37 + 0.38 * size;
    d.width = 1.6 + 2.6 * size;
    d.wobble = 17 * size;
    d.stuck = d.age = d.onGear = d.gearSteps = 0;
    d.dripAt = -1;
    d.maxAge = 1.45;
  }

  /** Preserve the measured hit, including its offset on blended skin.
   * Only the brief connection stays here. The bead follows the UV walk. */
  pin(bone: number, point: THREE.Vector3, normal: THREE.Vector3): void {
    this.joint = bone;
    _inv.copy(this.host!.bones[bone]!.matrixWorld).invert();
    this.local.copy(point).applyMatrix4(_inv);
    this.face.copy(normal).transformDirection(_inv);
  }

  grip(generation: number, point: THREE.Vector3, normal: THREE.Vector3): boolean {
    const c = this.host, bone = c?.bones[this.joint];
    if (!c || !bone || !this.d.active || generation !== this.generation || this.epoch !== c.epoch ||
        !c.root.visible || !c.mesh?.visible || c.isHidden?.(this.joint)) return false;
    point.copy(this.local).applyMatrix4(bone.matrixWorld);
    normal.copy(this.face).transformDirection(bone.matrixWorld);
    return true;
  }

  advance(dt: number): void { this.walk(this, dt); }

  /** Sample the same point twice through a pose change. Walking to
   * another triangle mustn't become a kick when leaving the cuff. */
  ride(track: BodyTrack, dt: number): void {
    const d = this.d, mesh = track.mesh!, id = mesh.triBone[d.tri]!;
    const bone = track.char!.bones[id], bind = track.bindPositions![id];
    if (!bone || !bind || track.char!.isHidden?.(id)) { d.active = false; return; }
    this.last.copy(this.position);
    const p = mesh.triPos, a = d.tri * 9;
    for (let k = 0; k < 3; ++k) this.position.setComponent(k, p[a + k]! * d.b0 +
      p[a + k + 3]! * d.b1 + p[a + k + 6]! * d.b2);
    this.position.sub(bind).applyMatrix4(bone.matrixWorld);
    if (dt === 0 && d.age > 0 && this.position.distanceToSquared(this.last) > 0.12 ** 2) {
      // A neighbouring triangle can fold away from the path as the
      // sleeve rotates. Let go instead of hopping the open gap.
      this.leave(this.last);
      return;
    }
    this.normal.fromArray(mesh.triNormal, d.tri * 3).transformDirection(bone.matrixWorld);
    if (dt > 0) {
      this.last.subVectors(this.position, this.last);
      if (this.last.lengthSq() > 0.44 ** 2) { d.active = false; return; }
      this.velocity.lerp(this.last.multiplyScalar(1 / dt).clampLength(0, 3.2), 1 - Math.exp(-24 * dt));
    }
  }

  leave(at: THREE.Vector3): void {
    this.position.copy(at).addScaledVector(this.normal, 0.008);
    this.velocity.addScaledVector(this.normal, 0.19);
    this.velocity.y = Math.min(0.6, this.velocity.y - 0.46);
    this.d.active = false;
    this.ready = true;
  }

  release(): void { this.host = null; this.d.active = false; }
}

/** Structural view of `Half` (`gore/sliced.ts`) for cut-edge surface blood tracking without circular imports. */
export interface SliceHalfHost {
  readonly mesh: THREE.Mesh;
  readonly side: {
    readonly geometry: THREE.BufferGeometry;
    readonly origin: THREE.Vector3;
    readonly min: THREE.Vector3;
    readonly max: THREE.Vector3;
  };
  readonly rag: { readonly active: boolean } | null;
  readonly ragRoot: THREE.Group | null;
  readonly ragBones: THREE.Bone[] | null;
  readonly splitAt: number;
  readonly sinking: number;
  readonly vapor: number;
  readonly scrap: boolean;
  readonly dry: boolean;
  setBloodLayer(layer: number): void;
}

const MAX_SLICE_TRACKS = 8;
const MAX_SLICE_HALVES = 10;
const MAX_SLICE_EMITTERS = 28;
const MAX_SLICE_BONES = 48;
const MAX_SLICE_DROPLETS = 96;

interface SliceEdgeEmitter {
  active: boolean;
  halfIdx: number;
  bone: number;
  tri: number;
  bx: number;
  by: number;
  bz: number;
  startDelay: number;
  duration: number;
  soaked: boolean;
  nextDrop: number;
}

interface SliceTrack {
  active: boolean;
  readonly token: object;
  mesh: WalkMesh | null;
  bindPositions: readonly THREE.Vector3[] | null;
  rigBones: readonly { readonly parent: number }[] | null;
  layer: number;
  born: number;
  boneCount: number;
  halfCount: number;
  readonly halves: (SliceHalfHost | null)[];
  readonly boneCutMat: THREE.Matrix4[];
  readonly boneCutInv: THREE.Matrix4[];
  readonly boneCutQuat: THREE.Quaternion[];
  readonly emitters: SliceEdgeEmitter[];
}

interface SliceDroplet {
  active: boolean;
  trackIdx: number;
  halfIdx: number;
  tri: number;
  prevTri: number;
  b0: number;
  b1: number;
  b2: number;
  volume: number;
  speed: number;
  width: number;
  fresh: number;
  wobble: number;
  stuck: number;
  age: number;
  maxAge: number;
  detachedDropSize: number;
  dripAt: number;
}

function makeSliceEmitter(): SliceEdgeEmitter {
  return {
    active: false, halfIdx: -1, bone: 0, tri: -1, bx: 0, by: 0, bz: 0,
    startDelay: CutBleedTuning.edgeRunDelay, duration: 5, soaked: false, nextDrop: 0,
  };
}

function makeSliceTrack(): SliceTrack {
  return {
    active: false,
    token: {},
    mesh: null,
    bindPositions: null,
    rigBones: null,
    layer: -1,
    born: 0,
    boneCount: 0,
    halfCount: 0,
    halves: Array.from({ length: MAX_SLICE_HALVES }, () => null),
    boneCutMat: Array.from({ length: MAX_SLICE_BONES }, () => new THREE.Matrix4()),
    boneCutInv: Array.from({ length: MAX_SLICE_BONES }, () => new THREE.Matrix4()),
    boneCutQuat: Array.from({ length: MAX_SLICE_BONES }, () => new THREE.Quaternion()),
    emitters: Array.from({ length: MAX_SLICE_EMITTERS }, makeSliceEmitter),
  };
}

function makeSliceDroplet(): SliceDroplet {
  return {
    active: false, trackIdx: -1, halfIdx: -1, tri: -1, prevTri: -1,
    b0: 0, b1: 0, b2: 0, volume: 0, speed: 0, width: 1.2, fresh: 1,
    wobble: 0, stuck: 0, age: 0, maxAge: 0, detachedDropSize: 1, dripAt: -1,
  };
}

const _inv = new THREE.Matrix4();
const _qInv = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _localOff = new THREE.Vector3();
const _localAxis = new THREE.Vector3();
const _worldPos = new THREE.Vector3();
const _worldVel = new THREE.Vector3();
const _bary = new Float32Array(3);
const _nbary = new Float32Array(3);
const _soak: SoakShape = { radius: 0, amount: 0, fresh: 0, gx: 0, gy: -1, gz: 0, stretch: 0 };
const _ga = new THREE.Vector3();
const _gb = new THREE.Vector3();
const _gq = new THREE.Quaternion();
const _invBoneMat = new THREE.Matrix4();
const _dribbleOpts = { position: _worldPos, volume: 0.62, pitchJitter: 0.08, localVariation: false };
const _splashOpts = { position: _worldPos, volume: 0.42, pitch: 1.15, delay: 0.18, localVariation: false };
const _squishOpts = { position: _worldPos, volume: 0.48, pitchJitter: 0.12, localVariation: false };
const FLOW_SEED = 0x1ea51c47, CUE_SEED = 0x9bf63c28;
const SOAK_SEED = 0x769ac63d;
const _sv = new THREE.Vector3();
const _sv2 = new THREE.Vector3();
const _sv3 = new THREE.Vector3();
const _ss = new THREE.Vector3();
const _sq = new THREE.Quaternion();
const _rimPicked = new Float32Array(MAX_SLICE_EMITTERS * 3);

export class SurfaceBloodField {
  private readonly sweep = new AirSweep();
  private readonly parcels = Array.from({ length: 3 }, () => new GarmentDrop((p, dt) => this.walkParcel(p, dt)));
  private readonly bodies: BodyTrack[] = Array.from({ length: SurfaceBloodTuning.maxBodies }, makeBody);
  private readonly byChar = new Map<object, number>();
  private readonly byRoot = new Map<THREE.Object3D, number>();
  private readonly droplets: SurfaceDroplet[] = Array.from({ length: SurfaceBloodTuning.maxDroplets }, makeDroplet);
  private dropCursor = 0;
  private readonly sliceTracks: SliceTrack[] = Array.from({ length: MAX_SLICE_TRACKS }, makeSliceTrack);
  private readonly bySliceToken = new Map<object, number>();
  private readonly sliceDroplets: SliceDroplet[] = Array.from({ length: MAX_SLICE_DROPLETS }, makeSliceDroplet);
  private sliceDropCursor = 0;
  private activeSliceTracks = 0;
  private sliceRng = 0x51a7e9c3;
  // A support can release a body a few frames earlier. Its first pool
  // must not shift an unrelated shot between the two landing times.
  private readonly soak = new SeededRandom();
  private readonly flow = new SeededRandom();
  private readonly cues = new SeededRandom();
  private pool: BloodSurfacePool | null = null;
  private poolWired = false;
  private lastWoundAudioAt = -10;
  private lastSingleSprayAt = -10;
  private lastDribbleAudioAt = -10;
  private lastSplashAudioAt = -10;
  private walkAcc = 0;
  private soaksLeft = 0;
  /** Cap synchronous hit-frame collar soaks so shotgun blasts / explosions don't stall one frame; overflow runs next frame. */
  private immediateSoaksLeft = 2;
  private rankAt = -10;
  private readonly nearD2 = new Float32Array(SurfaceBloodTuning.maxBodies);
  private readonly bodyDropCount = new Int16Array(SurfaceBloodTuning.maxBodies);
  /** Blood on separate kit over the bodies (front plates): `gearBlood.ts`. */
  readonly gear: GearBlood;

  /** Counters for unit tests and diagnostics. */
  dropletsSpawned = 0;
  dropletsDetached = 0;
  spurtsStarted = 0;
  sliceDropletsSpawned = 0;
  /** Why droplets ended (diagnostics): fell off a lip, ran off an open hem, a crease, pooled, dried up. */
  readonly ends = { lip: 0, hem: 0, crease: 0, pooled: 0, spent: 0, lipDrips: 0, caught: 0, gearDrips: 0 };

  constructor(
    private readonly ctx: Ctx,
    private readonly blood: BloodField,
    private readonly spurts: SpurtField,
    overridePool: BloodSurfacePool | null = null,
    private readonly pours: PourField | null = null,
  ) {
    this.pool = overridePool;
    this.soak.seed(SOAK_SEED);
    this.flow.seed(FLOW_SEED);
    this.cues.seed(CUE_SEED);
    this.gear = new GearBlood(ctx);
    if (blood.contacts?.motion) blood.contacts.walker = this;
  }

  // Authored scenes also sample the old stream to position the camera
  // and both hands. Leave their choreography intact until the handoff.
  private get localFlow(): boolean {
    return Gore12.runoff && !this.ctx.viewmodel?.execHands?.execActive;
  }

  private get localCues(): boolean {
    return Gore12.foley && !this.ctx.viewmodel?.execHands?.execActive;
  }

  // A change of support or visibility can change which emitter runs
  // first. Keep the walk, sound choice and gameplay draws independent.
  private flowRange(lo: number, hi: number): number {
    return this.localFlow ? lo + (hi - lo) * this.flow.next() : rand(lo, hi);
  }

  private cue(): number {
    return this.localCues ? this.cues.next() : Math.random();
  }

  /** Lazily resolves the shared `BloodSurfacePool` from `CharacterLibraryImpl` or a character's `ArchetypeData`. */
  private resolvePool(host?: Pick<ContactPiece, 'a'>): BloodSurfacePool | null {
    if (!this.pool) {
      const lib = this.ctx.characters as unknown as { bloodPool?: BloodSurfacePool } | undefined;
      this.pool = lib?.bloodPool ?? host?.a?.bloodPool ?? null;
    }
    if (this.pool && !this.poolWired) {
      this.poolWired = true;
      this.pool.onEvict = owner => this.onLayerEvicted(owner);
    }
    return this.pool;
  }

  private onLayerEvicted(owner: object): void {
    const idx = this.byChar.get(owner);
    if (idx !== undefined) {
      this.dropTrack(idx, false);
      return;
    }
    const sidx = this.bySliceToken.get(owner);
    if (sidx !== undefined) this.dropSliceTrack(sidx, false);
    else (owner as ContactPiece).setBloodMapLayer?.(0);
  }

  /** True if `char` is a flesh humanoid eligible for dynamic blood staining (excludes machines/drones/skitters/Titan). */
  private resolveHost(char: CharacterInstance): { host: SurfaceCharHost; mesh: WalkMesh; bind: readonly THREE.Vector3[]; pool: BloodSurfacePool } | null {
    const host = char as SurfaceCharHost;
    const a = host.a;
    if (!a || !a.interior || !a.walkMesh) return null;
    const pool = this.resolvePool(host);
    if (!pool) return null;
    return { host, mesh: a.walkMesh, bind: a.bindPositions, pool };
  }

  private ensureTrack(char: CharacterInstance, priority: number, trackKind: 'wound' | 'contact' | 'pool' = 'wound'): { idx: number; track: BodyTrack; pool: BloodSurfacePool } | null {
    const resolved = this.resolveHost(char);
    if (!resolved) return null;
    const { host, mesh, bind, pool } = resolved;
    const now = this.ctx.time.elapsed;

    let idx = this.byChar.get(char);
    if (idx !== undefined) {
      const t = this.bodies[idx]!;
      const layer = pool.acquire(char, priority, now);
      t.layer = layer;
      this.syncBloodLayer(t, this.maxActiveTier(t) / 3);
      return { idx, track: t, pool };
    }

    // A pressure mark must never evict an active bleed.
    if (trackKind === 'contact' && pool.activeCount >= BLOOD_MAP_LAYERS && (!Gore6.aging || !DevFlags.bloodMap || pool.layerOf(char) < 0)) return null;
    const layer = pool.acquire(char, priority, now);
    idx = -1;
    for (let i = 0; i < this.bodies.length; i++) {
      if (!this.bodies[i]!.active) {
        idx = i;
        break;
      }
    }
    if (idx < 0) return null;

    const t = this.bodies[idx]!;
    t.active = true;
    t.char = host;
    t.mesh = mesh;
    t.bindPositions = bind;
    t.layer = layer;
    t.soakLevel = 0;
    t.lastSoakAt = -10;
    const next = trackKind === 'pool' ? (Gore6.continuity ? this.soak.next : Math.random)
      : (this.localCues ? this.cues.next : Math.random);
    t.nextDribbleAt = now + (trackKind === 'contact' ? 0.7 : 0.35 + next() * (1.1 - 0.35));
    t.touchHand = -1;
    t.motion.reset();
    t.touches = t.nextTouchAt = 0;
    t.nextSquishAt = -10;
    t.dead = false;
    t.bled = 0;
    t.near = true;
    t.sentLayer = -1;
    t.sentActive = -1;
    t.sentSoak = -1;
    for (const em of t.emitters) {
      resetEmitter(em);
    }
    this.findGear(t, host);
    this.byChar.set(char, idx);
    this.byRoot.set(char.root, idx);
    this.bodyDropCount[idx] = 0;
    this.syncBloodLayer(t, 0);
    // A far body never gets a streak, not even its first.
    if (DevFlags.bloodFlow) this.rankNear();
    return { idx, track: t, pool };
  }

  private syncBloodLayer(t: BodyTrack, activeTier: number): void {
    const layer = t.layer + 1;
    const soak = t.soakLevel;
    if (t.sentLayer === layer && t.sentActive === activeTier && t.sentSoak === soak) return;
    t.sentLayer = layer;
    t.sentActive = activeTier;
    t.sentSoak = soak;
    t.char?.setBloodMapLayer?.(layer, activeTier, soak);
  }

  private maxActiveTier(t: BodyTrack): number {
    let best = 0;
    for (const em of t.emitters) if (em.active && em.tier > best) best = em.tier;
    return best;
  }

  /**
   * Starts or upgrades a bleeding wound on `char`: paints its initial 3D collar, seeds walking gravity droplets, and on
   * Tier 3 launches a beating arterial `SpurtField` blood rope.
   */
  bleedWound(char: CharacterInstance, opts: BleedWoundOptions): boolean {
    const bone = char.bones[opts.bone];
    if (!bone) return false;
    const existing = this.byChar.get(char);
    const isDead = existing !== undefined && this.bodies[existing]!.dead;
    const priority = isDead ? 1 : (opts.tier === 3 ? 4 : opts.tier === 2 ? 3 : 2);
    const res = this.ensureTrack(char, priority);
    if (!res) return false;
    const { idx, track, pool } = res;
    const mesh = track.mesh!;
    const bind = track.bindPositions!;
    const now = this.ctx.time.elapsed;

    // Transform world hit point into bone-local, then bind space (bind rotations are identity).
    bone.updateWorldMatrix(true, false);
    _inv.copy(bone.matrixWorld).invert();
    _localOff.copy(opts.point).applyMatrix4(_inv);
    const bindPos = bind[opts.bone];
    if (!bindPos) return false;
    const bx = _localOff.x + bindPos.x;
    const by = _localOff.y + bindPos.y;
    const bz = _localOff.z + bindPos.z;

    const tri = findNearestTri(mesh, opts.bone, bx, by, bz, _bary);
    if (tri < 0) return false;

    // Reuse an existing emitter on the same zone or within 5 cm on the same bone (prevents stacking duplicate ropes).
    let em: BleedEmitter | null = null;
    let sameWound = false;
    for (const e of track.emitters) {
      if (!e.active) continue;
      const sameZone = opts.zone !== undefined && e.zone === opts.zone && opts.zone !== '';
      const nearSameBone = e.bone === opts.bone && Math.hypot(e.bx - bx, e.by - by, e.bz - bz) < 0.065;
      if (sameZone || nearSameBone) {
        em = e;
        sameWound = sameZone;
        break;
      }
    }
    if (!em) {
      for (const e of track.emitters) {
        if (!e.active) {
          em = e;
          break;
        }
      }
    }
    if (!em) {
      // Replace the lowest-tier / oldest emitter on this body.
      em = track.emitters[0]!;
      for (const e of track.emitters) {
        if (e.tier < em.tier || (e.tier === em.tier && e.started < em.started)) em = e;
      }
      if (em.spurtId > 0) this.spurts.stop(em.spurtId);
      resetEmitter(em);
    }

    const wasActive = em.active;
    if (!wasActive) {
      resetEmitter(em);
      // Enforce the global emitter cap across all bodies combined before activating a fresh slot.
      while (this.activeEmitters >= SurfaceBloodTuning.maxEmittersTotal) {
        if (!this.evictLowestGlobalEmitter()) break;
      }
    }
    const upgrade = wasActive && opts.tier > em.tier;
    const keepTier = wasActive ? (Math.max(em.tier, opts.tier) as BloodTier) : opts.tier;
    const effSpec = tiers()[keepTier];
    if (DevFlags.bloodFlow) {
      // A new wound (or a worse one where one was) is more blood out of the body.
      const was = wasActive ? BLED_PER_WOUND[em.tier] : 0;
      track.bled = Math.min(1, track.bled + Math.max(BLED_PER_WOUND[keepTier] - was, wasActive ? 0.01 : 0));
    }

    em.active = true;
    em.bone = opts.bone;
    em.tri = tri;
    em.bx = bx;
    em.by = by;
    em.bz = bz;
    em.tier = keepTier;
    const dur = opts.duration ?? this.flowRange(effSpec.duration[0], effSpec.duration[1]);
    const soak = opts.soak ?? 1;
    const most = opts.soakMost ?? 0;
    if (wasActive) {
      if (opts.zone) em.zone = opts.zone;
      // A wound landing on one already bleeding keeps its own soak share (a gash's lip on an earlier gash stays a gash's).
      em.soakRadius = Math.max(em.soakRadius, effSpec.initRadius * soak);
      em.maxRadius = Math.max(em.maxRadius, effSpec.maxRadius * soak);
      // Tight only while every wound on it asked to be: a round into a gash's stain soaks as a round's. The same wound
      // bleeding again (its zone: a soldier going mortal from a katana cut) keeps its limit.
      if (most > 0) em.soakMost = em.soakMost > 0 ? Math.max(em.soakMost, most) : 0;
      else if (!sameWound) em.soakMost = 0;
      em.growPerSec = Math.max(em.growPerSec, effSpec.growPerSec);
      em.collarAmount = Math.max(em.collarAmount, effSpec.collarAmount);
      em.fresh = Math.max(em.fresh, effSpec.fresh);
      em.ends = Math.max(em.ends, now + dur);
    } else {
      em.zone = opts.zone ?? '';
      em.soakRadius = effSpec.initRadius * soak;
      em.maxRadius = effSpec.maxRadius * soak;
      em.soakMost = most;
      em.growPerSec = effSpec.growPerSec;
      em.collarAmount = effSpec.collarAmount;
      em.fresh = effSpec.fresh;
      em.ends = now + dur;
    }
    if (em.soakMost > 0) {
      em.soakRadius = Math.min(em.soakRadius, em.soakMost);
      em.maxRadius = Math.min(em.maxRadius, em.soakMost);
    }
    em.started = now;
    em.nextDrop = now + 0.04;
    em.nextSoak = now + 0.25;
    em.collarDone = false;
    if ((!wasActive || upgrade) && em.soakRadius > 0) {
      this.blood.contacts?.wound(char, opts.bone, _localOff, keepTier, em.ends - now, opts.normal);
    }

    // Immediate visible wound collar + initial trickle seed (budgeted per frame so shotgun/blast multi-hits don't spike).
    if (DevFlags.bloodFlow) {
      if (this.immediateSoaksLeft > 0) {
        this.immediateSoaksLeft--;
        this.paintSoak(track, em, char as SurfaceCharHost, 0);
      } else {
        em.nextSoak = now;
      }
      if (track.near) {
        const seedDrops = keepTier >= 2 ? 2 : 1;
        for (let i = 0; i < seedDrops; i++) this.spawnDroplet(idx, tri, _bary, keepTier, em.fresh);
      }
    } else {
      if (this.immediateSoaksLeft > 0) {
        this.immediateSoaksLeft--;
        pool.paintCollar(
          track.layer, mesh, tri, bx, by, bz, em.soakRadius, em.collarAmount, em.fresh,
          keepTier === 1 ? 0.3 : 0.55,
          this.nearbyBonesFor(char, opts.bone),
        );
      } else {
        em.nextSoak = now;
      }
      const seedDrops = keepTier === 3 ? 3 : keepTier === 2 ? 2 : 1;
      for (let i = 0; i < seedDrops; i++) {
        this.spawnDroplet(idx, tri, _bary, keepTier, em.fresh);
      }
    }

    // Tier 3 arterial spurt rope (unless caller suppressed it or one is already running on this emitter).
    const startedSpurt = keepTier === 3 && opts.withSpurt !== false && (em.spurtId <= 0 || upgrade);
    if (startedSpurt) {
      if (em.spurtId > 0) this.spurts.stop(em.spurtId);
      if (opts.normal && opts.normal.lengthSq() > 1e-6) {
        bone.getWorldQuaternion(_qInv).invert();
        _localAxis.copy(opts.normal).normalize().applyQuaternion(_qInv);
      } else {
        // Default outward away from the bone's center line, tilted slightly up.
        _localAxis.set(_localOff.x, Math.max(0.18, _localOff.y * 0.25 + 0.18), _localOff.z);
        if (_localAxis.lengthSq() < 1e-4) _localAxis.set(0, 0.25, 1);
        _localAxis.normalize();
      }
      const power = opts.spurtPower ?? effSpec.spurtPower;
      em.baseSpurtPower = power;
      const effPower = em.held ? power * SurfaceBloodTuning.clutchSpurtScale : power;
      em.spurtId = this.spurts.start(bone, _localOff, _localAxis, char.root, Math.min(dur, 18), effPower, 0.22);
      this.spurtsStarted++;
    }

    // Positional 3D wound bleeding sound from the wound itself (rate-limited and multi-take-first so hits never loop one clip).
    if (now - this.lastWoundAudioAt >= 1.8 && (!wasActive || upgrade)) {
      const audio = this.ctx.audio;
      // The first draw of a replayable local stream repeats across rooms.
      // Lead with a multi-take source. Save a single take for the first
      // opening after a lull, never a sustained group of hits.
      const single = now - this.lastSingleSprayAt >= 4.5 &&
        (!this.localCues || (this.lastWoundAudioAt >= 0 && now - this.lastWoundAudioAt >= 4.5));
      if (startedSpurt) {
        this.lastWoundAudioAt = now;
        const useShort = single && this.cue() < 0.2;
        if (useShort) this.lastSingleSprayAt = now;
        audio?.play(useShort ? 'blood_spray_short' : 'blood_spray_jet', {
          position: opts.point,
          localVariation: this.localCues,
          volume: useShort ? 0.52 : 0.6,
          pitchJitter: useShort ? 0.12 : 0.09,
        });
      } else if (keepTier === 2) {
        this.lastWoundAudioAt = now;
        const roll = this.cue();
        if (single && roll < 0.2) {
          this.lastSingleSprayAt = now;
          audio?.play('blood_spray_short', { position: opts.point, localVariation: this.localCues, volume: 0.42, pitchJitter: 0.13 });
        } else if (roll < 0.65) {
          audio?.play('blood_spray_jet', { position: opts.point, localVariation: this.localCues, volume: 0.42, pitchJitter: 0.11 });
        } else {
          audio?.play('blood_dribble', { position: opts.point, localVariation: this.localCues, volume: 0.7, pitchJitter: 0.1 });
        }
      }
    }

    this.syncBloodLayer(track, this.maxActiveTier(track) / 3);
    return true;
  }

  /**
   * Marks which bone/zone is currently clutched by a wounded soldier's hand: damps arterial jet power by ~55%,
   * slows surface drip rate, and stains the clutching hand/forearm with fresh blood.
   */
  setClutch(char: CharacterInstance, heldBone: number | null, handBone?: number, forearmBone?: number): void {
    const idx = this.byChar.get(char);
    if (idx === undefined) return;
    const track = this.bodies[idx]!;
    const pool = this.resolvePool(track.char ?? undefined);
    let clutchedActive = false, newClutch = false;

    for (const em of track.emitters) {
      if (!em.active) continue;
      const shouldHold = heldBone !== null && em.bone === heldBone;
      if (shouldHold) clutchedActive = true;
      if (shouldHold !== em.held) {
        if (shouldHold) newClutch = true;
        em.held = shouldHold;
        if (em.spurtId > 0) {
          this.spurts.setPower(em.spurtId, shouldHold ? em.baseSpurtPower * SurfaceBloodTuning.clutchSpurtScale : em.baseSpurtPower);
        }
      }
    }

    // Blood transfers onto the clutching hand and forearm.
    if (clutchedActive && pool && track.mesh && track.layer >= 0) {
      const flow = DevFlags.bloodFlow;
      if (newClutch && handBone !== undefined) this.blood.contacts?.glove(char, handBone, 0.82);
      if (handBone !== undefined) pool.paintBone(track.layer, track.mesh, handBone, flow ? 0.7 : 0.85, flow ? 0.8 : 0.95);
      if (forearmBone !== undefined) pool.paintBone(track.layer, track.mesh, forearmBone, flow ? 0.22 : 0.45, flow ? 0.4 : 0.7);
    }
  }

  /**
   * Stops active bleeding emitters on `char` (e.g. wound dressed, medic revived, or fire cauterised).
   * Existing blood stains remain on the model and gradually lose their fresh sheen.
   */
  stopBleeding(char: CharacterInstance, zone?: string): void {
    const idx = this.byChar.get(char);
    if (idx === undefined) return;
    const track = this.bodies[idx]!;
    for (const em of track.emitters) {
      if (!em.active) continue;
      if (zone !== undefined && em.zone !== zone) continue;
      em.active = false;
      em.held = false;
      if (em.spurtId > 0) {
        this.spurts.stop(em.spurtId);
        em.spurtId = -1;
      }
    }
    this.syncBloodLayer(track, this.maxActiveTier(track) / 3);
  }

  /**
   * Called when a bleeding body dies: heart pressure drops so arterial ropes taper off over ~2 s,
   * while existing surface droplets keep walking under gravity in the new fallen pose.
   */
  onDeath(char: CharacterInstance): void {
    const idx = this.byChar.get(char);
    if (idx === undefined) return;
    const track = this.bodies[idx]!;
    track.dead = true;
    this.pours?.strings?.forget(char);
    const now = this.ctx.time.elapsed;
    for (const em of track.emitters) {
      if (!em.active) continue;
      em.held = false;
      if (DevFlags.bloodFlow) {
        // The heart stops but the body goes on draining: the wound oozes on for a while, slowing (the clot in `update`),
        // its soak spreading down whichever way the body now lies.
        const [lo, hi] = DEAD_BLEED[em.tier];
        em.started = now;
        em.ends = now + this.flowRange(lo, hi);
        em.collarDone = false;
      } else {
        // Heart stops pumping: residual ooze tapers off over a few seconds.
        em.ends = Math.min(em.ends, now + (em.tier === 3 ? 4.5 : 3.0));
      }
      if (em.spurtId > 0) {
        this.spurts.clampRemaining(em.spurtId, 2.0, 0.65);
      }
    }
    this.resolvePool(track.char ?? undefined)?.setPriority(char, 1);
  }

  /** A pressure point restricted to the contacting bone and plate.
   * Slip is measured in the recipient's frame, so carrying two bodies
   * together leaves one spot. No emitter or wound is created. */
  paintContact(host: ContactHost, bone: number, point: THREE.Vector3, ink: number, from?: THREE.Vector3, fingers?: THREE.Vector3): boolean {
    return this.print(host, bone, point, ink, from, fingers);
  }

  private print(host: ContactHost, bone: number, point: THREE.Vector3, ink: number, from?: THREE.Vector3, fingers?: THREE.Vector3,
    parcel?: GarmentDrop, skin?: THREE.Vector3): boolean {
    const joint = host.bones[bone];
    const part = host as ContactPiece;
    const a = part.a, mesh = a?.walkMesh, origin = a?.bindPositions[bone];
    if (!joint || !origin || !a?.interior || !mesh?.boneTris[bone]?.length || (host as SurfaceCharHost).isHidden?.(bone)) return false;
    const pool = this.resolvePool(part);
    if (!pool) return false;
    // The skin query already interpolated the exact bind coordinate.
    // Inverting only the dominant joint can slide a hit across a seam.
    if (skin) _localOff.copy(skin);
    else _localOff.copy(point).applyMatrix4(_inv.copy(joint.matrixWorld).invert()).add(origin);
    const { x, y, z } = _localOff;
    const tri = findNearestTri(mesh, bone, x, y, z, _bary);
    if (tri < 0 || mesh.triBone[tri] !== bone) return false;
    // Capsules need not fit the render mesh exactly. Snap to the actual
    // skin within a small allowance, never through to a distant shell.
    const p = mesh.triPos, i = tri * 9;
    const u = _bary[0]!, v = _bary[1]!, w = _bary[2]!;
    const sx = p[i]! * u + p[i + 3]! * v + p[i + 6]! * w;
    const sy = p[i + 1]! * u + p[i + 4]! * v + p[i + 7]! * w;
    const sz = p[i + 2]! * u + p[i + 5]! * v + p[i + 8]! * w;
    if ((sx - x) ** 2 + (sy - y) ** 2 + (sz - z) ** 2 > 0.10 ** 2) return false;

    let track: BodyTrack | null = null;
    let layer: number;
    if ('rig' in host) {
      track = this.ensureTrack(host, 1, 'contact')?.track ?? null;
      if (!track || track.layer < 0) return false;
      layer = track.layer;
      parcel?.start(host, this.byChar.get(host)!, tri, u, v, w, point, ink);
    } else {
      if (!part.setBloodMapLayer) return false;
      layer = pool.layerOf(host);
      if (layer < 0) {
        if (pool.activeCount >= BLOOD_MAP_LAYERS) return false;
        layer = pool.acquire(host, 0, this.ctx.time.elapsed);
        part.setBloodMapLayer(layer + 1);
      }
    }

    const wide = bone === H.chest || bone === H.spine || bone === H.hips;
    const radius = parcel ? 0.031 + 0.055 * ink : (wide && !fingers ? 0.125 : 0.072) * (0.65 + 0.35 * ink);
    const amount = Math.sqrt(ink);
    const slip = from && _sv.copy(from).applyMatrix4(_inv).add(origin).distanceTo(_localOff);
    if (slip && slip < 0.25) {
      _sv2.subVectors(_sv, _localOff).normalize();
      _soak.radius = radius * 0.7;
      _soak.amount = amount;
      _soak.fresh = 0.85;
      _soak.gx = _sv2.x; _soak.gy = _sv2.y; _soak.gz = _sv2.z;
      _soak.stretch = slip / _soak.radius;
      pool.paintSoak(layer, mesh, tri, sx, sy, sz, _soak);
    } else pool.paintCollar(layer, mesh, tri, sx, sy, sz, radius, amount, 0.85);

    if (!track || (bone === H.chest && z <= origin.z)) return true;
    for (let i = 0; i < track.gearCount; i++) {
      const ref = track.gear[i]!;
      if (ref.bone !== bone || ref.mesh?.parent !== joint || !this.gearReady(ref) || !this.toGear(track, ref, x, y, z, _ga)) continue;
      const slot = this.gearSlot(ref);
      if (!slot) continue;
      if (slip && slip < 0.25 && this.toGear(track, ref, _sv.x, _sv.y, _sv.z, _gb)) {
        this.gear.paintLine(slot, _gb.x, _gb.y, _ga.x, _ga.y, radius * 0.87, amount, 0.85);
      }
      // Keep the pad short of the fingers even on a saturated glove.
      const pad = fingers ? radius * 0.78 : slip ? radius * 0.69 : radius;
      this.gear.paintSoak(slot, _ga.x, _ga.y, pad, 0, -1, fingers ? 0 : 0.24, amount, 0.85);
      if (fingers) {
        // The glove axis is projected onto the plate in its own frame.
        // A wrist-on press presents no usable finger direction.
        _gb.copy(fingers).transformDirection(_inv).transformDirection(ref.inv);
        const length = Math.hypot(_gb.x, _gb.y);
        if (length < 0.45) continue;
        const dx = _gb.x / length, dy = _gb.y / length;
        for (let j = 0; j < 4; j++) {
          const offset = (j - 1.5) * 0.02;
          const x0 = _ga.x - dy * offset, y0 = _ga.y + dx * offset;
          const reach = 0.103 - Math.abs(offset) * 0.57;
          this.gear.paintLine(slot, x0 + 0.03 * dx, y0 + 0.03 * dy, x0 + reach * dx, y0 + reach * dy, 0.014, amount * 0.82, 0.81);
        }
      }
    }
    return true;
  }

  /**
   * Soaks the floor-facing side of a downed, crawling, or settled body lying in wet blood.
   */
  soakPool(char: CharacterInstance, floorY: number, amount = 0.72, maxHeight = 0.22): boolean {
    const res = this.ensureTrack(char, 1, 'pool');
    if (!res) return false;
    const { track, pool } = res;
    const now = this.ctx.time.elapsed;
    if (now - track.lastSoakAt < SurfaceBloodTuning.soakInterval) return false;
    track.lastSoakAt = now;

    char.root.updateMatrixWorld(true);
    const soaked = pool.paintFloorSoak(track.layer, track.mesh!, char.bones, track.bindPositions!, floorY, maxHeight, amount, 0.55);
    if (soaked) {
      track.soakLevel = Math.min(1, track.soakLevel + amount * 0.45);
      this.syncBloodLayer(track, this.maxActiveTier(track) / 3);
      if (now >= track.nextSquishAt) {
        const hip = char.bones[0];
        if (hip) {
          _worldPos.setFromMatrixPosition(hip.matrixWorld);
          const listener = this.ctx.player?.position;
          if (!listener || _worldPos.distanceToSquared(listener) <= 14 * 14) {
            const next = Gore6.continuity ? this.soak.next : Math.random;
            track.nextSquishAt = now + (1.3 + next() * (2.2 - 1.3));
            _squishOpts.localVariation = Gore6.continuity;
            this.ctx.audio?.play('blood_squish', _squishOpts);
          }
        }
      }
    }
    return soaked;
  }

  /** Drops tracking when a character leaves the scene or is reclaimed/baked. */
  forget(char: CharacterInstance): void {
    const idx = this.byChar.get(char);
    if (idx !== undefined) this.dropTrack(idx, true);
    else this.pours?.forget(char);
  }

  private dropTrack(idx: number, releaseLayer: boolean): void {
    const track = this.bodies[idx]!;
    if (!track.active) return;
    const char = track.char;
    for (const p of this.parcels) if (p.host === char) p.d.active = false;
    for (const em of track.emitters) {
      if (em.spurtId > 0) this.spurts.stop(em.spurtId);
      resetEmitter(em);
    }
    for (const d of this.droplets) {
      if (d.active && d.bodyIdx === idx) d.active = false;
    }
    for (let g = 0; g < track.gearCount; g++) {
      const ref = track.gear[g]!;
      if (ref.slot) this.gear.release(ref.slot);
      ref.slot = null;
      ref.mesh = null;
    }
    track.gearCount = 0;
    if (char) {
      this.pours?.forget(char);
      this.byChar.delete(char);
      this.byRoot.delete(char.root);
      char.setBloodMapLayer?.(0, 0, 0);
      if (releaseLayer) this.resolvePool(char)?.release(char);
    }
    track.active = false;
    track.char = null;
    track.mesh = null;
    track.bindPositions = null;
    track.layer = -1;
    track.sentLayer = -1;
    track.sentActive = -1;
    track.sentSoak = -1;
  }

  /**
   * Transfers a character's surface blood layer (or acquires a fresh one) to newly sliced organic halves so pre-slice
   * stains stay intact and cut-edge blood begins running down the outside skin/clothes under gravity from ~0.4 s after
   * the split (`CutBleedTuning.edgeRunDelay`), dripping off edges.
   */
  handoffToSlice(char: CharacterInstance, halves: readonly SliceHalfHost[]): boolean {
    const resolved = this.resolveHost(char);
    if (!resolved) {
      this.forget(char);
      return false;
    }
    let eligible = 0;
    for (let i = 0; i < halves.length; i++) {
      const h = halves[i]!;
      if (!h.scrap && !h.dry && h.vapor < 0) eligible++;
    }
    if (eligible === 0) {
      this.forget(char);
      return false;
    }

    const { mesh, bind, pool } = resolved;
    const now = this.ctx.time.elapsed;

    // Pick a free slice track slot, or evict the oldest active one.
    let trackIdx = -1;
    let oldestIdx = 0;
    let oldestBorn = Infinity;
    for (let i = 0; i < this.sliceTracks.length; i++) {
      const st = this.sliceTracks[i]!;
      if (!st.active) {
        trackIdx = i;
        break;
      }
      if (st.born < oldestBorn) {
        oldestBorn = st.born;
        oldestIdx = i;
      }
    }
    if (trackIdx < 0) {
      this.dropSliceTrack(oldestIdx, true);
      trackIdx = oldestIdx;
    }

    const track = this.sliceTracks[trackIdx]!;
    const bodyIdx = this.byChar.get(char);
    let layer: number;
    if ((bodyIdx !== undefined && pool.layerOf(char) >= 0) || (Gore6.aging && pool.remembered(char))) {
      if (bodyIdx !== undefined) {
        // attachPlates clones the mesh with its wet material. Keep that slot alive while the cut is held.
        for (const ref of this.bodies[bodyIdx]!.gear) {
          const slot = ref.slot;
          if (!slot) continue;
          for (const half of halves) {
            const copy = half.mesh.children.find(m => m instanceof THREE.Mesh && m.material === slot.material);
            if (!(copy instanceof THREE.Mesh)) continue;
            this.gear.transfer(slot, copy);
            ref.slot = null;
            break;
          }
        }
        this.dropTrack(bodyIdx, false);
      }
      layer = pool.transfer(char, track.token, 2, now);
    } else {
      if (bodyIdx !== undefined) this.dropTrack(bodyIdx, true);
      layer = pool.acquire(track.token, 2, now);
    }

    track.active = true;
    track.mesh = mesh;
    track.bindPositions = bind;
    track.rigBones = char.rig.bones;
    track.layer = layer;
    track.born = now;
    track.halfCount = 0;
    for (let i = 0; i < track.halves.length; i++) track.halves[i] = null;
    for (let i = 0; i < halves.length && track.halfCount < MAX_SLICE_HALVES; i++) {
      const h = halves[i]!;
      if (h.scrap || h.dry || h.vapor >= 0) continue;
      track.halves[track.halfCount++] = h;
      h.setBloodLayer(layer + 1);
    }

    // Snapshot slice-moment bone transforms so rigid halves compute live gravity without per-frame allocation.
    char.root.updateMatrixWorld(true);
    const boneCount = Math.min(char.bones.length, MAX_SLICE_BONES);
    track.boneCount = boneCount;
    for (let b = 0; b < boneCount; b++) {
      const mat = char.bones[b]!.matrixWorld;
      track.boneCutMat[b]!.copy(mat);
      track.boneCutInv[b]!.copy(mat).invert();
      mat.decompose(_sv, track.boneCutQuat[b]!, _ss);
    }

    for (const em of track.emitters) {
      em.active = false;
      em.halfIdx = -1;
      em.soaked = false;
    }
    this.bySliceToken.set(track.token, trackIdx);
    this.activeSliceTracks++;

    this.seedSliceEmitters(track);
    return true;
  }

  /**
   * Scans Group 1 (cut face) of each sliced half for outer pale skin/fat rim vertices (`RIM_COLOR`) and snaps spaced
   * cut-edge emitters onto the outer `WalkMesh` so gravity streaks run down from the cut edges over skin and clothes.
   */
  private seedSliceEmitters(track: SliceTrack): void {
    const mesh = track.mesh;
    const bind = track.bindPositions;
    if (!mesh || !bind || track.halfCount === 0) return;

    let emCount = 0;
    let pickedCount = 0;
    const minDistSq = 0.036 * 0.036;
    const perHalfCap = Math.max(6, Math.ceil(MAX_SLICE_EMITTERS / track.halfCount));
    const snapPad = 0.045;

    for (let hi = 0; hi < track.halfCount && emCount < MAX_SLICE_EMITTERS; hi++) {
      const h = track.halves[hi];
      if (!h) continue;
      const geo = h.side.geometry;
      const pos = geo.getAttribute('position');
      const col = geo.getAttribute('color');
      const idxAttr = geo.getIndex();
      if (!pos || !col) continue;
      let group1: { start: number; count: number; materialIndex?: number } | null = null;
      for (let g = 0; g < geo.groups.length; g++) {
        if (geo.groups[g]!.materialIndex === 1) {
          group1 = geo.groups[g]!;
          break;
        }
      }
      if (!group1 || group1.count <= 0) continue;

      const skinIdx = geo.getAttribute('skinIndex');
      const count = group1.count;
      const step = Math.max(1, Math.floor(count / 420));
      let addedForHalf = 0;
      const origin = h.side.origin;
      const sMin = h.side.min;
      const sMax = h.side.max;

      for (let k = 0; k < count && emCount < MAX_SLICE_EMITTERS && addedForHalf < perHalfCap; k += step) {
        const v = idxAttr ? idxAttr.getX(group1.start + k) : group1.start + k;
        // Match outer skin/fat rim vertices (`RIM_COLOR` ≈ 0.95, 0.72, 0.62) and exclude bone discs (0.98, 0.93, 0.82).
        const cr = col.getX(v);
        const cg = col.getY(v);
        const cb = col.getZ(v);
        if (cr < 0.84 || cg < 0.60 || cg > 0.80 || cb < 0.52 || cb > 0.70) continue;

        const wx = pos.getX(v) + origin.x;
        const wy = pos.getY(v) + origin.y;
        const wz = pos.getZ(v) + origin.z;

        let tooClose = false;
        for (let p = 0; p < pickedCount; p++) {
          const o = p * 3;
          const dx = wx - _rimPicked[o]!;
          const dy = wy - _rimPicked[o + 1]!;
          const dz = wz - _rimPicked[o + 2]!;
          if (dx * dx + dy * dy + dz * dz < minDistSq) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;

        // Candidate bones: vertex skinIndex (when present) plus the three nearest rig bones at slice time.
        let b0 = -1, b1 = -1, b2 = -1, b3 = -1;
        if (skinIdx) {
          const sb = skinIdx.getX(v) | 0;
          if (sb >= 0 && sb < track.boneCount) b0 = sb;
        }
        let d1 = Infinity, d2 = Infinity, d3 = Infinity;
        for (let b = 0; b < track.boneCount; b++) {
          const me = track.boneCutMat[b]!.elements;
          const dx = wx - me[12]!;
          const dy = wy - me[13]!;
          const dz = wz - me[14]!;
          const dist2 = dx * dx + dy * dy + dz * dz;
          if (dist2 < d1) {
            d3 = d2; b3 = b2;
            d2 = d1; b2 = b1;
            d1 = dist2; b1 = b;
          } else if (dist2 < d2) {
            d3 = d2; b3 = b2;
            d2 = dist2; b2 = b;
          } else if (dist2 < d3) {
            d3 = dist2; b3 = b;
          }
        }

        let bestBone = -1;
        let bestTri = -1;
        let bestDistSq = 0.14 * 0.14;
        let bestBx = 0, bestBy = 0, bestBz = 0;

        for (let c = 0; c < 4; c++) {
          const cand = c === 0 ? b0 : c === 1 ? b1 : c === 2 ? b2 : b3;
          if (cand < 0 || cand >= track.boneCount) continue;
          if (c === 1 && cand === b0) continue;
          if (c === 2 && (cand === b0 || cand === b1)) continue;
          if (c === 3 && (cand === b0 || cand === b1 || cand === b2)) continue;
          const bindPos = bind[cand];
          if (!bindPos) continue;
          _sv2.set(wx, wy, wz).applyMatrix4(track.boneCutInv[cand]!);
          const bx = _sv2.x + bindPos.x;
          const by = _sv2.y + bindPos.y;
          const bz = _sv2.z + bindPos.z;
          const tri = findNearestTri(mesh, cand, bx, by, bz, _bary);
          if (tri < 0) continue;
          const tp = tri * 9;
          const px = mesh.triPos[tp]! * _bary[0]! + mesh.triPos[tp + 3]! * _bary[1]! + mesh.triPos[tp + 6]! * _bary[2]!;
          const py = mesh.triPos[tp + 1]! * _bary[0]! + mesh.triPos[tp + 4]! * _bary[1]! + mesh.triPos[tp + 7]! * _bary[2]!;
          const pz = mesh.triPos[tp + 2]! * _bary[0]! + mesh.triPos[tp + 5]! * _bary[1]! + mesh.triPos[tp + 8]! * _bary[2]!;
          // Keep the snapped triangle inside this sliced half so e.g. a lower waist half paints trousers, not chest.
          _sv.set(px - bindPos.x, py - bindPos.y, pz - bindPos.z).applyMatrix4(track.boneCutMat[cand]!).sub(origin);
          if (
            _sv.x < sMin.x - snapPad || _sv.x > sMax.x + snapPad
            || _sv.y < sMin.y - snapPad || _sv.y > sMax.y + snapPad
            || _sv.z < sMin.z - snapPad || _sv.z > sMax.z + snapPad
          ) continue;
          const ddx = px - bx, ddy = py - by, ddz = pz - bz;
          const ds = ddx * ddx + ddy * ddy + ddz * ddz;
          if (ds < bestDistSq) {
            bestDistSq = ds;
            bestBone = cand;
            bestTri = tri;
            bestBx = px; bestBy = py; bestBz = pz;
          }
        }
        if (bestTri < 0) continue;

        const em = track.emitters[emCount++]!;
        em.active = true;
        em.halfIdx = hi;
        em.bone = bestBone;
        em.tri = bestTri;
        em.bx = bestBx;
        em.by = bestBy;
        em.bz = bestBz;
        em.startDelay = CutBleedTuning.edgeRunDelay + this.sliceRand(-0.02, 0.14);
        em.duration = this.sliceRand(4.5, 7.5);
        em.soaked = false;
        em.nextDrop = 0;

        const o = pickedCount * 3;
        _rimPicked[o] = wx;
        _rimPicked[o + 1] = wy;
        _rimPicked[o + 2] = wz;
        pickedCount++;
        addedForHalf++;
      }
    }
  }

  /** Releases tracking when a sliced half is removed from the scene. */
  forgetSliceHalf(half: SliceHalfHost): void {
    if (this.activeSliceTracks === 0) return;
    for (let ti = 0; ti < this.sliceTracks.length; ti++) {
      const track = this.sliceTracks[ti]!;
      if (!track.active) continue;
      let found = -1;
      let remaining = 0;
      for (let hi = 0; hi < track.halfCount; hi++) {
        if (track.halves[hi] === half) {
          half.setBloodLayer(0);
          track.halves[hi] = null;
          found = hi;
        } else if (track.halves[hi]) {
          remaining++;
        }
      }
      if (found < 0) continue;
      for (const em of track.emitters) {
        if (em.active && em.halfIdx === found) em.active = false;
      }
      for (const d of this.sliceDroplets) {
        if (d.active && d.trackIdx === ti && d.halfIdx === found) d.active = false;
      }
      if (remaining === 0) this.dropSliceTrack(ti, true);
      return;
    }
  }

  private dropSliceTrack(idx: number, releaseLayer: boolean): void {
    const track = this.sliceTracks[idx]!;
    if (!track.active) return;
    for (const em of track.emitters) {
      em.active = false;
      em.halfIdx = -1;
      em.soaked = false;
    }
    for (const d of this.sliceDroplets) {
      if (d.active && d.trackIdx === idx) d.active = false;
    }
    for (let hi = 0; hi < track.halfCount; hi++) {
      const h = track.halves[hi];
      if (h) h.setBloodLayer(0);
      track.halves[hi] = null;
    }
    this.bySliceToken.delete(track.token);
    if (releaseLayer) this.pool?.release(track.token);
    track.active = false;
    track.mesh = null;
    track.bindPositions = null;
    track.rigBones = null;
    track.layer = -1;
    track.halfCount = 0;
    track.boneCount = 0;
    this.activeSliceTracks = Math.max(0, this.activeSliceTracks - 1);
  }

  bleedPlateCut(char: CharacterInstance, plate: THREE.Mesh, segments: readonly number[], normal: THREE.Vector3): void {
    if (!plate.userData.bloodGear) return;
    const body = this.ensureTrack(char, 3);
    if (!body?.track.near) return;
    const ref = body.track.gear.find(g => g.mesh === plate);
    if (!ref) return;
    const slot = this.gearSlot(ref);
    if (slot) this.gear.cut(slot, segments, normal);
  }

  /** Let fresh cuts run while the victim is still moving. These leave the same UV stains the pieces inherit,
   * without claiming a wound emitter or triggering a spurt. Space the starts on the visible surface. */
  bleedCutLine(char: CharacterInstance, segments: readonly number[], bones: Int32Array, eye: THREE.Vector3): void {
    const body = this.ensureTrack(char, 3);
    if (!body || !body.track.near) return;
    const { track, idx } = body;
    const mesh = track.mesh!;
    const rng = mulberry32(bones.length * 7919 + this.dropletsSpawned);
    const starts: THREE.Vector3[] = [];
    const candidates = Array.from(bones.keys());
    let room = SurfaceBloodTuning.bodyDrops;
    for (const d of this.droplets) if (d.active && d.bodyIdx === idx) room--;
    while (candidates.length && starts.length < Math.min(7, room)) {
      const k = Math.floor(rng() * candidates.length);
      const i = candidates[k]!;
      candidates[k] = candidates[candidates.length - 1]!;
      candidates.pop();
      const o = i * 9;
      const mid = _v.fromArray(segments, o).lerp(_worldPos.fromArray(segments, o + 3), 0.5);
      const normal = _worldPos.fromArray(segments, o + 6);
      if (Math.abs(normal.y) > 0.84 || normal.dot(_localOff.subVectors(eye, mid).normalize()) < 0.32) continue;
      if (starts.some(p => p.distanceToSquared(mid) < 0.056 ** 2)) continue;
      const b = bones[i]!;
      const bone = char.bones[b], bind = track.bindPositions![b];
      if (!bone || !bind) continue;
      const local = _localOff.copy(mid).applyMatrix4(_inv.copy(bone.matrixWorld).invert()).add(bind);
      const tri = findNearestTri(mesh, b, local.x, local.y, local.z, _bary);
      if (tri < 0) continue;
      starts.push(mid.clone());
      this.spawnDroplet(idx, tri, _bary, 1, 1, rng);
    }
  }

  private spawnDroplet(bodyIdx: number, tri: number, bary: Float32Array, tier: BloodTier, fresh: number, cutRng?: () => number): void {
    let slot: SurfaceDroplet | null = null;
    for (let i = 0; i < this.droplets.length; i++) {
      const k = (this.dropCursor + i) % this.droplets.length;
      if (!this.droplets[k]!.active) {
        slot = this.droplets[k]!;
        this.dropCursor = (k + 1) % this.droplets.length;
        break;
      }
    }
    if (!slot) {
      slot = this.droplets[this.dropCursor]!;
      this.dropCursor = (this.dropCursor + 1) % this.droplets.length;
    }
    const spec = tiers()[tier];
    slot.active = true;
    slot.bodyIdx = bodyIdx;
    slot.tier = tier;
    slot.tri = tri;
    slot.prevTri = -1;
    slot.fromCut = !!cutRng;
    if (cutRng) {
      // Begin exactly on the line. The quicker streams carry more blood and go farther.
      const size = cutRng();
      slot.b0 = bary[0]!; slot.b1 = bary[1]!; slot.b2 = bary[2]!;
      slot.width = 0.6 + size * 0.48;
      slot.speed = 0.17 + size * 0.36 + cutRng() * 0.1;
      slot.volume = 0.96 + size * 0.32;
      slot.wobble = cutRng() * Math.PI * 2;
      slot.age = -cutRng() * 0.09;
      slot.maxAge = 0.55 + size * 0.68;
    } else {
      // Slight barycentric jitter so consecutive rivulets take slightly different paths down the torso/legs.
      let b0 = Math.max(0.05, bary[0]! + this.flowRange(-0.18, 0.18));
      let b1 = Math.max(0.05, bary[1]! + this.flowRange(-0.18, 0.18));
      let b2 = Math.max(0.05, bary[2]! + this.flowRange(-0.18, 0.18));
      const sum = b0 + b1 + b2;
      slot.b0 = b0 / sum;
      slot.b1 = b1 / sum;
      slot.b2 = b2 / sum;
      slot.volume = this.flowRange(spec.dropVolume[0], spec.dropVolume[1]);
      slot.speed = this.flowRange(spec.dropSpeed[0], spec.dropSpeed[1]);
      slot.width = this.flowRange(spec.dropWidth[0], spec.dropWidth[1]);
      slot.wobble = this.flowRange(0, Math.PI * 2);
      slot.age = 0;
      slot.maxAge = DevFlags.bloodFlow
        ? (tier === 3 ? this.flowRange(9, 14) : tier === 2 ? this.flowRange(7, 11) : this.flowRange(4, 7))
        : (tier === 3 ? this.flowRange(5.5, 9.0) : tier === 2 ? this.flowRange(4.0, 7.0) : this.flowRange(2.2, 4.0));
    }
    slot.fresh = fresh;
    slot.stuck = 0;
    slot.detachedDropSize = tier === 3 ? 1.25 : tier === 2 ? 1.0 : 0.72;
    slot.dripAt = -1;
    slot.onGear = 0;
    slot.gearSteps = 0;
    this.dropletsSpawned++;
  }

  /** Steps all active wound emitters, walking surface droplets, freshness decay, and GPU partial layer uploads. */
  update(dt: number): void {
    this.blood.contacts?.resolve();
    const pool = this.resolvePool();
    if (!pool) return;
    const stepDt = Math.min(Math.max(dt, 0), 0.05);
    const now = this.ctx.time.elapsed;
    const flow = DevFlags.bloodFlow;
    this.soaksLeft = SurfaceBloodTuning.soaksPerFrame;
    this.immediateSoaksLeft = 2;
    if (flow && now - this.rankAt >= 0.5) {
      this.rankAt = now;
      this.rankNear();
    }

    // 1. Tick emitters & prune departed/reclaimed bodies.
    for (let i = 0; i < this.bodies.length; i++) {
      const t = this.bodies[i]!;
      if (!t.active) continue;
      const char = t.char!;
      const detached = !char.root.parent || !char.root.visible;
      if (detached || pool.layerOf(char) !== t.layer) {
        this.dropTrack(i, detached && pool.layerOf(char) === t.layer);
        continue;
      }

      let loudest: BleedEmitter | null = null;
      if (flow) {
        // Blood the game put on the body in other ways (a blown-open chest, lying in a pool) spreads its soaks too; and
        // the far level of detail, which has no blood map, shows how much it has bled.
        const wet = char.bloodiness ?? 0;
        if (wet * 0.8 > t.bled) t.bled = wet * 0.8;
        if (t.bled * 0.85 > wet + 0.02) char.setBloodiness?.(t.bled * 0.85);
      }
      for (const em of t.emitters) {
        if (!em.active) continue;
        if (now >= em.ends || char.isHidden?.(em.bone)) {
          em.active = false;
          if (em.spurtId > 0) {
            this.spurts.stop(em.spurtId);
            em.spurtId = -1;
          }
          continue;
        }
        if (!loudest || em.tier > loudest.tier) loudest = em;

        if (flow) {
          this.flowEmitter(i, t, em, char, now, stepDt);
          continue;
        }

        // Creeping soak collar around the active wound.
        if (!em.collarDone && now >= em.nextSoak) {
          em.nextSoak = now + 0.35;
          const growth = em.growPerSec * 0.35 * (em.held ? 0.55 : 1);
          if (em.soakRadius < em.maxRadius) em.soakRadius = Math.min(em.maxRadius, em.soakRadius + growth);
          const life = clamp((now - em.started) / Math.max(0.01, em.ends - em.started));
          const changed = pool.paintCollar(
            t.layer, t.mesh!, em.tri, em.bx, em.by, em.bz,
            em.soakRadius, em.collarAmount * (1 - life * 0.25), em.fresh * (1 - life * 0.35),
            em.tier === 1 ? 0.3 : 0.65,
            this.nearbyBonesFor(char, em.bone),
          );
          if (em.soakRadius >= em.maxRadius && !changed) em.collarDone = true;
        }

        // Spawn gravity-walking surface droplets.
        if (now >= em.nextDrop) {
          const spec = TIERS[em.tier];
          const life = clamp((now - em.started) / Math.max(0.01, em.ends - em.started));
          const heldMul = em.held ? SurfaceBloodTuning.clutchIntervalScale : 1;
          const clotMul = 1 + life * 1.4;
          em.nextDrop = now + this.flowRange(spec.dropEvery[0], spec.dropEvery[1]) * heldMul * clotMul;
          triBarycentric(t.mesh!, em.tri, em.bx, em.by, em.bz, _bary);
          clampBarycentric(_bary);
          this.spawnDroplet(i, em.tri, _bary, em.tier, em.fresh * (1 - life * 0.3));
        }
      }

      if (DevFlags.handTransfer && loudest && t.near && !t.dead) this.touchWound(t, char, pool, now);

      if (DevFlags.shedDrops && loudest && t.near && stepDt > 0 && !loudest.held &&
          now - loudest.started < 3 && this.ctx.player?.eye?.distanceToSquared(char.root.position) < 10 ** 2) {
        const bone = char.bones[loudest.bone], pivot = t.bindPositions?.[loudest.bone];
        if (bone && pivot) {
          _worldPos.set(loudest.bx, loudest.by, loudest.bz).sub(pivot).applyMatrix4(bone.matrixWorld);
          t.motion.follow(this.blood, _worldPos, loudest.bone, loudest.started, loudest.tier, now);
        }
      }

      // Intimate 3D blood trickling/dribbling right from actively bleeding wounds within earshot.
      if (loudest && now >= t.nextDribbleAt && now - this.lastDribbleAudioAt >= 0.8) {
        const bone = char.bones[loudest.bone];
        const bindPos = t.bindPositions?.[loudest.bone];
        if (bone && bindPos) {
          _v.set(loudest.bx - bindPos.x, loudest.by - bindPos.y, loudest.bz - bindPos.z);
          _worldPos.copy(_v).applyMatrix4(bone.matrixWorld);
          const listener = this.ctx.player?.position;
          if (!listener || _worldPos.distanceToSquared(listener) <= 18 * 18) {
            this.lastDribbleAudioAt = now;
            t.nextDribbleAt = now + 4.5 + this.cue() * 3;
            _dribbleOpts.localVariation = this.localCues;
            _dribbleOpts.volume = loudest.tier === 3 ? 1 : loudest.tier === 2 ? 0.82 : 0.62;
            this.ctx.audio?.play('blood_dribble', _dribbleOpts);
          } else {
            t.nextDribbleAt = now + 1.0;
          }
        }
      }

      const activeTier = loudest ? loudest.tier / 3 : 0;
      this.syncBloodLayer(t, activeTier);
    }

    // 1b. Tick sliced-half cut-edge emitters (zero cost when no cut is active).
    if (this.activeSliceTracks > 0) this.updateSlices(now, pool);

    // 2. Step surface-walking droplets along live posed world gravity.
    if (stepDt > 0) {
      if (flow) {
        // A few steps a second are enough for blood creeping centimetres a second, and each step dirties a layer.
        this.walkAcc += stepDt;
        if (this.walkAcc >= 1 / SurfaceBloodTuning.walkHz) {
          const step = Math.min(this.walkAcc, 0.1);
          this.walkAcc = 0;
          this.bodyDropCount.fill(0);
          for (let i = 0; i < this.droplets.length; i++) {
            const d = this.droplets[i]!;
            if (!d.active) continue;
            this.stepDroplet(d, step, pool);
            if (d.active) this.bodyDropCount[d.bodyIdx] = this.bodyDropCount[d.bodyIdx]! + 1;
          }
          if (this.activeSliceTracks > 0) {
            for (let i = 0; i < this.sliceDroplets.length; i++) {
              const d = this.sliceDroplets[i]!;
              if (!d.active) continue;
              this.stepSliceDroplet(d, step, pool);
            }
          }
        }
      } else {
        for (let i = 0; i < this.droplets.length; i++) {
          const d = this.droplets[i]!;
          if (!d.active) continue;
          this.stepDroplet(d, stepDt, pool);
        }
        if (this.activeSliceTracks > 0) {
          for (let i = 0; i < this.sliceDroplets.length; i++) {
            const d = this.sliceDroplets[i]!;
            if (!d.active) continue;
            this.stepSliceDroplet(d, stepDt, pool);
          }
        }
      }
      // 3. Gently dull bright fresh sheen once pumping stops.
      pool.decayFreshness(stepDt);
    }

    // 4. Upload only dirty layers to GPU.
    pool.flush(flow ? SurfaceBloodTuning.uploadsPerFrame : BLOOD_MAP_LAYERS, now);
    this.gear.flush(stepDt);
  }

  /** Two prints per ordinary reach, on the nearest side of the actual
   * glove. The special wound hold already paints the hand and forearm. */
  private touchWound(t: BodyTrack, char: SurfaceCharHost, pool: BloodSurfacePool, now: number): void {
    const handId = char.anim?.woundHand ?? -1;
    if (handId !== t.touchHand) {
      t.touchHand = handId;
      t.nextTouchAt = t.touches = 0;
    }
    if (handId < 0 || t.touches >= 2 || now < t.nextTouchAt) return;
    t.nextTouchAt = now + 0.074;
    const hand = char.bones[handId], origin = t.bindPositions?.[handId], mesh = t.mesh;
    if (!hand || !origin || !mesh?.boneTris[handId]?.length || char.isHidden?.(handId)) return;
    _inv.copy(hand.matrixWorld).invert();
    let nearest = 0.19 * 0.19;
    let wound: BleedEmitter | undefined;
    for (const em of t.emitters) {
      if (!em.active || em.held || em.bone === handId) continue;
      const bone = char.bones[em.bone], pivot = t.bindPositions?.[em.bone];
      if (!bone || !pivot) continue;
      _v.set(em.bx, em.by, em.bz).sub(pivot).applyMatrix4(bone.matrixWorld).applyMatrix4(_inv);
      const dist = _v.lengthSq();
      if (dist >= nearest) continue;
      nearest = dist;
      _localOff.copy(_v);
      wound = em;
    }
    if (!wound) return;
    _localOff.add(origin);
    const { x, y, z } = _localOff;
    const tri = findNearestTri(mesh, handId, x, y, z, _bary);
    if (tri < 0 || mesh.triBone[tri] !== handId) return;
    // paintCollar tests actual distances at texel centres. A near miss
    // leaves no mark, even if the wrist crossed the broad-phase sphere.
    const r = Math.min(0.067, 0.039 + wound.soakRadius * 0.58);
    if (pool.paintCollar(t.layer, mesh, tri, x, y, z, r, 0.85, wound.fresh, 0.22)) {
      this.blood.contacts?.glove(char, handId, 0.68 * wound.fresh);
      t.touches++;
      t.nextTouchAt = now + 0.18;
      const pivot = t.bindPositions?.[wound.bone];
      const eye = this.ctx.player?.eye;
      if (DevFlags.wetStrings && this.pours?.strings && pivot && eye && char.root.position.distanceToSquared(eye) < 6.5 ** 2) {
        // Anchor the other end to the nearest point on the glove, not
        // the wrist joint. Store both points in their own bone frames.
        const p = mesh.triPos, a = tri * 9;
        const u = _bary[0]!, v = _bary[1]!, w = _bary[2]!;
        _localOff.set(p[a]! * u + p[a + 3]! * v + p[a + 6]! * w,
          p[a + 1]! * u + p[a + 4]! * v + p[a + 7]! * w,
          p[a + 2]! * u + p[a + 5]! * v + p[a + 8]! * w).sub(origin);
        _v.set(wound.bx, wound.by, wound.bz).sub(pivot);
        this.pours.strings.touch(char, wound.bone, _v, handId, _localOff, now);
      }
    }
  }

  /** Marks the nearest few bleeding bodies within `nearRange` of the player as near: only they get walking streaks. */
  private rankNear(): void {
    const T = SurfaceBloodTuning;
    const p = this.ctx.player?.position;
    const c = this.ctx.render?.camera?.position;
    const from = (p && typeof p.x === 'number' && Number.isFinite(p.x))
      ? p
      : (c && typeof c.x === 'number' && Number.isFinite(c.x) ? c : null);
    const maxD2 = T.nearRange * T.nearRange;
    const d2s = this.nearD2;
    const n = this.bodies.length;
    if (!from) {
      for (let k = 0; k < n; k++) {
        const t = this.bodies[k]!;
        if (t.active && t.char) t.near = true;
      }
      return;
    }
    const fx = from.x, fy = from.y, fz = from.z;
    for (let k = 0; k < n; k++) {
      const t = this.bodies[k]!;
      if (!t.active || !t.char) {
        d2s[k] = -1;
        continue;
      }
      const hip = t.char.bones[0];
      if (!hip) {
        d2s[k] = 0;
        t.near = true;
        continue;
      }
      const e = hip.matrixWorld.elements;
      const dx = e[12]! - fx, dy = e[13]! - fy, dz = e[14]! - fz;
      d2s[k] = dx * dx + dy * dy + dz * dz;
    }
    for (let k = 0; k < n; k++) {
      const d2 = d2s[k]!;
      if (d2 < 0) continue;
      const t = this.bodies[k]!;
      if (!t.char!.bones[0]) continue;
      if (d2 > maxD2) {
        t.near = false;
        continue;
      }
      let nearer = 0;
      for (let j = 0; j < n && nearer < T.nearBodies; j++) {
        if (j === k) continue;
        const od2 = d2s[j]!;
        if (od2 < 0) continue;
        if (od2 < d2 || (od2 === d2 && j < k)) nearer++;
      }
      t.near = nearer < T.nearBodies;
    }
  }

  /** One bleeding wound's frame under `DevFlags.bloodFlow`: the body bleeds, the soak spreads, streaks set off. */
  private flowEmitter(idx: number, t: BodyTrack, em: BleedEmitter, char: SurfaceCharHost, now: number, dt: number): void {
    const T = SurfaceBloodTuning;
    const life = clamp((now - em.started) / Math.max(0.01, em.ends - em.started));
    t.bled = Math.min(1, t.bled + BLED_PER_SECOND[em.tier] * dt * (1 - life * 0.6));
    if (now >= em.nextSoak && this.soaksLeft > 0) {
      const every = t.near ? T.soakEvery : T.farSoakEvery;
      em.nextSoak = now + every;
      // A body that has bled a lot spreads every soak on it further: shot up badly enough, they meet and drench him.
      // A tight soak (a katana's gash or stab hole: `soakMost`) is not spread by it.
      const maxR = Math.min(T.maxSoakRadius, em.soakMost > 0 ? em.maxRadius : em.maxRadius * (1 + 1.6 * t.bled));
      if (em.soakRadius < maxR) {
        const rate = em.growPerSec * (1 + t.bled) * (em.held ? 0.55 : 1) * (1 - life * 0.5) * (t.dead ? 0.8 : 1);
        em.soakRadius = Math.min(maxR, em.soakRadius + rate * every);
      }
      this.paintSoak(t, em, char, life);
    }
    if (now >= em.nextDrop) {
      const spec = FLOW_TIERS[em.tier];
      const heldMul = em.held ? T.clutchIntervalScale : 1;
      const clotMul = 1 + life * (t.dead ? 2.5 : 1.4);
      em.nextDrop = now + this.flowRange(spec.dropEvery[0], spec.dropEvery[1]) * heldMul * clotMul;
      if (t.near && this.bodyDropCount[idx]! < T.bodyDrops && t.mesh) {
        // Each sets off from somewhere across the soak's width and a little below the wound, so the runs fan out as
        // separate thin rivulets instead of piling into one band.
        const tri = this.spreadStart(t.mesh, em, char);
        this.spawnDroplet(idx, tri, _bary, em.tier, em.fresh * (1 - life * 0.3));
        this.bodyDropCount[idx] = this.bodyDropCount[idx]! + 1;
      }
    }
  }

  /** A start for a streak within the wound's soak (barycentrics left in `_bary`): across the slope and a little down. */
  private spreadStart(mesh: WalkMesh, em: BleedEmitter, char: SurfaceCharHost): number {
    const n = em.tri * 3;
    const nx = mesh.triNormal[n]!, ny = mesh.triNormal[n + 1]!, nz = mesh.triNormal[n + 2]!;
    const bone = char.bones[em.bone];
    let gx = 0, gy = -1, gz = 0;
    if (bone) {
      const me = bone.matrixWorld.elements;
      const gl = Math.hypot(me[1]!, me[5]!, me[9]!) || 1;
      gx = -me[1]! / gl; gy = -me[5]! / gl; gz = -me[9]! / gl;
    }
    // Across the slope on the skin (n x g), and down it (g less its part along n).
    let ax = ny * gz - nz * gy, ay = nz * gx - nx * gz, az = nx * gy - ny * gx;
    const al = Math.hypot(ax, ay, az);
    const nd = nx * gx + ny * gy + nz * gz;
    let dx = gx - nx * nd, dy = gy - ny * nd, dz = gz - nz * nd;
    const dl = Math.hypot(dx, dy, dz);
    if (al < 1e-3 || dl < 1e-3) {
      triBarycentric(mesh, em.tri, em.bx, em.by, em.bz, _bary);
      clampBarycentric(_bary);
      return em.tri;
    }
    ax /= al; ay /= al; az /= al;
    dx /= dl; dy /= dl; dz /= dl;
    const r = em.soakRadius;
    const across = this.flowRange(-0.75, 0.75) * r;
    const down = this.flowRange(0, 0.45) * r;
    const tri = findNearestTri(mesh, em.bone, em.bx + ax * across + dx * down, em.by + ay * across + dy * down, em.bz + az * across + dz * down, _bary);
    if (tri >= 0) return tri;
    triBarycentric(mesh, em.tri, em.bx, em.by, em.bz, _bary);
    clampBarycentric(_bary);
    return em.tri;
  }

  /** Paints the wound's soak as it is now, if it has spread or the body has turned since it was last painted. */
  private paintSoak(t: BodyTrack, em: BleedEmitter, char: SurfaceCharHost, life: number): void {
    const pool = this.pool;
    const bone = char.bones[em.bone];
    if (!pool || !t.mesh || !bone || t.layer < 0) return;
    const me = bone.matrixWorld.elements;
    let gx = -me[1]!, gy = -me[5]!, gz = -me[9]!;
    const gl = Math.hypot(gx, gy, gz);
    if (gl < 1e-4) return;
    gx /= gl; gy /= gl; gz /= gl;
    const turned = em.pgx * gx + em.pgy * gy + em.pgz * gz < 0.97;
    // Most of a texel of growth (or a twelfth of a big soak) or a turn of 14 degrees: nothing new to paint otherwise.
    if (em.paintedR > 0 && em.soakRadius - em.paintedR < Math.max(0.008, em.paintedR * 0.08) && !turned) return;
    this.soaksLeft--;
    em.paintedR = em.soakRadius;
    em.pgx = gx; em.pgy = gy; em.pgz = gz;
    _soak.radius = em.soakRadius;
    _soak.amount = em.collarAmount * (1 - life * 0.2);
    _soak.fresh = em.fresh * (1 - life * 0.35);
    _soak.gx = gx; _soak.gy = gy; _soak.gz = gz;
    // A tight soak reaches only half as much further downhill near by: the streaks running from it are the rest.
    _soak.stretch = (t.near ? SurfaceBloodTuning.soakStretch * (em.soakMost > 0 ? 0.5 : 1) : SurfaceBloodTuning.farSoakStretch)
      * (em.tier === 1 ? 0.75 : 1);
    pool.paintSoak(t.layer, t.mesh, em.tri, em.bx, em.by, em.bz, _soak, this.nearbyBonesFor(char, em.bone));
    if (t.gearCount > 0) this.gearSoak(t, char, em);
  }

  /** Finds the kit hanging on `char`'s bones that blood shows on (`userData.bloodGear`, set where the plate is fitted). */
  private findGear(t: BodyTrack, char: SurfaceCharHost): void {
    t.gearCount = 0;
    const bones = char.bones;
    for (let b = 0; b < bones.length && t.gearCount < MAX_GEAR; b++) {
      const kids = bones[b]!.children;
      for (let k = 0; k < kids.length && t.gearCount < MAX_GEAR; k++) {
        const m = kids[k] as THREE.Mesh;
        const info = m.userData?.bloodGear as BloodGearInfo | undefined;
        if (!info || !(m as THREE.Mesh).isMesh) continue;
        const ref = t.gear[t.gearCount++]!;
        ref.mesh = m;
        ref.bone = b;
        ref.info = info;
        ref.slot = null;
      }
    }
  }

  /** Bind-space point to a plate's own space (bind rotations are identity, so bone space is bind less the bone's place). */
  private toGear(t: BodyTrack, ref: GearRef, x: number, y: number, z: number, out: THREE.Vector3): boolean {
    const bp = t.bindPositions![ref.bone]!;
    out.set(x - bp.x, y - bp.y, z - bp.z).applyMatrix4(ref.inv);
    const { w, h, depth } = ref.info;
    return Math.abs(out.x) < w / 2 && Math.abs(out.y) < h / 2 && out.z < depth + 0.03 && out.z > -0.2;
  }

  /** True if the plate can take blood now (shown, still on him, a slot to hold it), its `inv` refreshed. */
  private gearReady(ref: GearRef): boolean {
    const m = ref.mesh;
    if (!m || !m.visible || !m.parent || m.parent.type !== 'Bone') return false;
    m.updateMatrix();
    ref.inv.copy(m.matrix).invert();
    return true;
  }

  private gearSlot(ref: GearRef): GearSlot | null {
    const s = this.gear.acquire(ref.mesh!, ref.info);
    ref.slot = s;
    return s;
  }

  /** The wound's soak where it lies under a plate's face, painted on the plate. */
  private gearSoak(t: BodyTrack, char: SurfaceCharHost, em: BleedEmitter): void {
    for (let g = 0; g < t.gearCount; g++) {
      const ref = t.gear[g]!;
      if (!this.gearReady(ref)) continue;
      const bp = t.bindPositions![ref.bone]!;
      _ga.set(em.bx - bp.x, em.by - bp.y, em.bz - bp.z).applyMatrix4(ref.inv);
      const { w, h, depth } = ref.info;
      const r = _soak.radius;
      const reach = r * (1 + _soak.stretch);
      // The soak's middle in front of his back and within its reach of the plate's face.
      if (_ga.z < -0.2 || _ga.z > depth + 0.05) continue;
      if (_ga.x < -w / 2 - reach || _ga.x > w / 2 + reach || _ga.y < -h / 2 - reach || _ga.y > h / 2 + reach) continue;
      // World down in the plate's own space, across its face.
      const bone = char.bones[ref.bone]!;
      const me = bone.matrixWorld.elements;
      _gb.set(-me[1]!, -me[5]!, -me[9]!).applyQuaternion(_gq.copy(ref.mesh!.quaternion).invert());
      const dl = Math.hypot(_gb.x, _gb.y) || 1;
      const slot = this.gearSlot(ref);
      if (!slot) continue;
      this.gear.paintSoak(slot, _ga.x, _ga.y, r, _gb.x / dl, _gb.y / dl, _soak.stretch, _soak.amount, _soak.fresh);
    }
  }

  /**
   * A streak's step from bind-space a to b, painted on any plate whose face it runs under. Running off a plate's bottom
   * edge, a drop falls off the edge (the streak goes on down the body below, as it already does).
   */
  private gearStreak(t: BodyTrack, d: SurfaceDroplet, ax: number, ay: number, az: number, bx: number, by: number, bz: number, cov: number): void {
    let on = 0;
    for (let g = 0; g < t.gearCount; g++) {
      const ref = t.gear[g]!;
      if (!this.gearReady(ref)) continue;
      const inA = this.toGear(t, ref, ax, ay, az, _ga);
      const inB = this.toGear(t, ref, bx, by, bz, _gb);
      if (inA || inB) {
        const slot = this.gearSlot(ref);
        if (!slot) continue;
        // Body-map texels are 1.17 cm on a Trooper; on the plate a little wider, so a run reads from across the room.
        this.gear.paintLine(slot, _ga.x, _ga.y, _gb.x, _gb.y, d.width * 0.0117 * 1.15, Math.max(0.45, cov), d.fresh);
        on = d.parcel ? g + 1 : 1;
        d.gearSteps++;
      } else if ((d.parcel ? d.onGear === g + 1 : d.onGear) &&
          _gb.y < -ref.info.h / 2 && Math.abs(_gb.x) < ref.info.w / 2) {
        // Off the bottom edge: feed a bone-attached pour lip when bloodFlow is on, else drop directly.
        _ga.set(_gb.x, -ref.info.h / 2, ref.info.depth * 0.5);
        ref.mesh!.localToWorld(_ga);
        if (d.parcel) {
          d.parcel.leave(_ga);
          return;
        }
        const gearBone = t.char?.bones[ref.bone];
        if (this.pours && DevFlags.bloodFlow && t.char && gearBone) {
          _invBoneMat.copy(gearBone.matrixWorld).invert();
          _v.copy(_ga).applyMatrix4(_invBoneMat);
          if (this.pours.feed(t.char, gearBone, ref.bone, _v.x, _v.y, _v.z, clamp(d.volume * 0.48, 0.38, 0.68), d.tier)) {
            d.active = false;
            this.ends.gearDrips++;
            return;
          }
        }
        // A distant plate may lose the last stream slot to a nearer one.
        _worldVel.set(Math.sin(d.wobble) * 0.1, -0.5, Math.cos(d.wobble) * 0.1);
        this.blood.drip(_ga, _worldVel, d.detachedDropSize, this.localFlow ? this.flow.next : undefined);
        this.ends.gearDrips++;
      }
    }
    d.onGear = on;
  }

  intercept(origin: THREE.Vector3, start: THREE.Vector3, axis: THREE.Vector3, distance: number,
    ink: number, clear?: ClearPath): CaughtTip | null {
    const wet = this.blood.contacts;
    if (!wet || ink < 0.012 || !Gore6.carried) return null;
    let parcel: GarmentDrop | undefined;
    const limit = this.ctx.render.qualityLevel === 3 ? 3 : 1;
    for (let i = 0; i < limit; ++i) if (!this.parcels[i]!.host) { parcel = this.parcels[i]; break; }
    if (!parcel) return null;
    const hit = this.sweep.sample(this.ctx, origin, start, axis, distance, !!clear);
    const char = this.sweep.target;
    this.sweep.target = null;
    if (!hit || !char || (clear && (hit.surface?.part !== -1 || !clear(origin, start, hit.point)))) return null;
    if (!this.print(char, hit.bone, hit.point, Math.min(1, Math.cbrt(ink)),
        undefined, undefined, parcel, hit.surface?.part === -1 ? hit.surface.point : undefined)) return null;
    if (clear) parcel.pin(hit.bone, hit.point, hit.normal);
    parcel.picked = wet.receive(char, hit.bone, hit.point, hit.normal, ink * 0.28);
    // The first splash and wet print are no longer available to drip.
    parcel.load = ink * 0.78 - parcel.picked;
    parcel.ride(this.bodies[parcel.d.bodyIdx]!, 0);
    return parcel;
  }

  private walkParcel(p: GarmentDrop, dt: number): void {
    const d = p.d, track = this.bodies[d.bodyIdx]!, pool = this.pool;
    if (!pool || !d.active || !p.host || p.epoch !== p.host.epoch || track.char !== p.host ||
        !p.host.root.visible || !Gore6.carried || !DevFlags.bloodFlow || track.layer < 0) {
      d.volume = 0;
      return;
    }
    p.ride(track, dt);
    const steps = Math.min(8, Math.ceil(dt * 60));
    for (let i = 0; d.active && i < steps; i++) this.stepDroplet(d, dt / steps, pool);
    if (d.active) p.ride(track, 0);
    if (!d.active && !p.ready) d.volume = 0;
  }

  private stepDroplet(d: SurfaceDroplet, dt: number, pool: BloodSurfacePool): void {
    const track = this.bodies[d.bodyIdx];
    if (!track || !track.active || !track.char || !track.mesh || !track.bindPositions) {
      d.active = false;
      return;
    }
    d.age += dt;
    if (d.age < 0) return;
    if (d.age >= d.maxAge || d.volume <= 0.05) {
      d.active = false;
      this.ends.spent++;
      return;
    }
    const flow = DevFlags.bloodFlow;

    const char = track.char;
    const mesh = track.mesh;
    const bind = track.bindPositions;
    let remaining = dt;

    for (let hop = 0; hop < SurfaceBloodTuning.maxCrossingsPerStep && remaining > 1e-4; hop++) {
      const tri = d.tri;
      const boneIdx = mesh.triBone[tri]!;
      const bone = char.bones[boneIdx];
      const bindPos = bind[boneIdx];
      if (!bone || !bindPos || char.isHidden?.(boneIdx)) {
        d.active = false;
        return;
      }

      // World gravity (0, -1, 0) pulled into this bone's bind space via R^T * (0, -1, 0) = (-m[1], -m[5], -m[9]).
      const me = bone.matrixWorld.elements;
      let gx = -me[1]!, gy = -me[5]!, gz = -me[9]!;
      const gl = Math.hypot(gx, gy, gz);
      if (gl < 1e-4) {
        d.active = false;
        return;
      }
      gx /= gl; gy /= gl; gz /= gl;

      const nc = tri * 3;
      const nx = mesh.triNormal[nc]!, ny = mesh.triNormal[nc + 1]!, nz = mesh.triNormal[nc + 2]!;
      const nDotG = nx * gx + ny * gy + nz * gz;

      // Current 3D bind position & UV.
      const tp = tri * 9;
      const px = mesh.triPos[tp]! * d.b0 + mesh.triPos[tp + 3]! * d.b1 + mesh.triPos[tp + 6]! * d.b2;
      const py = mesh.triPos[tp + 1]! * d.b0 + mesh.triPos[tp + 4]! * d.b1 + mesh.triPos[tp + 7]! * d.b2;
      const pz = mesh.triPos[tp + 2]! * d.b0 + mesh.triPos[tp + 5]! * d.b1 + mesh.triPos[tp + 8]! * d.b2;

      const tu = tri * 6;
      const u0 = mesh.triUv[tu]! * d.b0 + mesh.triUv[tu + 2]! * d.b1 + mesh.triUv[tu + 4]! * d.b2;
      const v0 = mesh.triUv[tu + 1]! * d.b0 + mesh.triUv[tu + 3]! * d.b1 + mesh.triUv[tu + 5]! * d.b2;

      const isHumanoid = bind.length >= 17 && char.rig.bones[0]?.name === 'hips';
      let hipUpY = -gy;
      if (isHumanoid) {
        const hipBone = char.bones[0];
        if (hipBone) {
          const he = hipBone.matrixWorld.elements;
          const hl = Math.hypot(he[4]!, he[5]!, he[6]!) || 1;
          hipUpY = he[5]! / hl;
        }
      }

      // Higher pour-off edges (jacket/vest hem, belt line, hanging hands, lying body side edge):
      // when PourField is active, stop the streak at the edge and feed a bone-attached pour lip there
      // instead of running all the way down to the boot.
      if (flow && this.pours && isHumanoid) {
        const lying = Math.abs(hipUpY) < 0.50;
        const standing = hipUpY > 0.55;
        if (lying && nDotG >= 0.26 && d.age > 0.14) {
          // Lying body: lowest side edge of torso or limb curves under toward the floor -> pour beside body.
          this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, clamp(d.volume * 0.48, 0.36, 0.68), nx * 0.014, ny * 0.014, nz * 0.014);
          d.active = false;
          this.ends.lip++;
          return;
        }
        if ((boneIdx === 7 || boneIdx === 10) && d.age > 0.10 && (nDotG >= 0.25 || (gy < -0.45 && py <= bindPos.y - 0.045))) {
          // Hanging hand or fingertips -> pour directly off the hand/fingers.
          this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, clamp(d.volume * 0.48, 0.36, 0.68), nx * 0.008, ny * 0.008, nz * 0.008);
          d.active = false;
          this.ends.lip++;
          return;
        }
        if ((boneIdx === 6 || boneIdx === 9) && Math.abs(gy) < 0.50 && nDotG >= 0.34 && d.age > 0.14) {
          // Horizontal forearm underside (e.g. rifle hold) -> pour off the forearm edge.
          this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, clamp(d.volume * 0.48, 0.36, 0.68), nx * 0.010, ny * 0.010, nz * 0.010);
          d.active = false;
          this.ends.lip++;
          return;
        }
        if (standing && boneIdx <= 2 && gy < -0.55) {
          const hipY = bind[0]!.y;
          const vestOverhang = nDotG >= 0.36 && py <= hipY + 0.24 && d.age > 0.14;
          const beltHem = py <= hipY + 0.07 && d.age > 0.16;
          if (vestOverhang || beltHem) {
            const hl = Math.hypot(nx, nz);
            const ox = hl > 1e-3 ? (nx / hl) * 0.018 : nx * 0.018;
            const oz = hl > 1e-3 ? (nz / hl) * 0.018 : nz * 0.018;
            this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, clamp(d.volume * 0.48, 0.38, 0.68), ox, 0, oz);
            d.active = false;
            this.ends.lip++;
            return;
          }
        }
      }

      // Overhang check: surface faces strongly downward -> droplet drips off into the air!
      if (nDotG > SurfaceBloodTuning.overhangDot && d.age > 0.14) {
        if (!flow || d.parcel) {
          this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, clamp(d.volume, 0.25, 1));
          d.active = false;
          this.ends.lip++;
          return;
        }
        // A lip (the bottom of a pouch, a vest's hem, a bent knee): a drop falls off it now and then, and the rest of
        // the trickle runs round it on to the cloth below, so the streak goes on down the body.
        if (d.dripAt < 0 || d.age - d.dripAt >= SurfaceBloodTuning.lipEvery) {
          d.dripAt = d.age;
          this.detachToWorld(bone, boneIdx, bindPos, px, py, pz, d, track, SurfaceBloodTuning.lipDrip);
          this.ends.lipDrips++;
          d.volume -= SurfaceBloodTuning.lipDrip;
          if (d.volume <= 0.2) {
            d.active = false;
            this.ends.lip++;
            return;
          }
          const caught = findStepDownTri(mesh, tri, px, py, pz, gx, gy, gz, SurfaceBloodTuning.lipReach, _nbary, this.nearbyBonesFor(char, boneIdx));
          if (caught >= 0 && caught !== tri) {
            this.ends.caught++;
            const tc = caught * 6;
            const cu = mesh.triUv[tc]! * _nbary[0]! + mesh.triUv[tc + 2]! * _nbary[1]! + mesh.triUv[tc + 4]! * _nbary[2]!;
            const cv = mesh.triUv[tc + 1]! * _nbary[0]! + mesh.triUv[tc + 3]! * _nbary[1]! + mesh.triUv[tc + 5]! * _nbary[2]!;
            pool.paintStreak(track.layer, cu, cv, cu, cv, d.width * 1.2, clamp(d.volume * 0.8, 0.2, 0.9), d.fresh);
            d.prevTri = -1;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            return;
          }
        }
        // Nothing below to take it: it creeps on along the underside (or pools there, as on a flat top).
      }

      // Project gravity onto triangle plane: flow = g - N * (N · g).
      let fx = gx - nx * nDotG;
      let fy = gy - ny * nDotG;
      let fz = gz - nz * nDotG;
      const fl = Math.hypot(fx, fy, fz);

      if (fl < SurfaceBloodTuning.flatFloor) {
        // Flat top surface (shoulder, chest lying face-up): pool slightly and slow down.
        d.stuck += remaining;
        pool.paintStreak(track.layer, u0, v0, u0, v0, d.width * 1.25, Math.min(0.9, d.volume * 0.65), d.fresh);
        d.volume -= remaining * 0.25;
        if (d.stuck >= SurfaceBloodTuning.stallLife) {
          d.active = false;
          this.ends.pooled++;
        }
        return;
      }

      d.stuck = 0;
      fx /= fl; fy /= fl; fz /= fl;

      // Subtle organic cloth-weave meander perpendicular to flow.
      d.wobble += remaining * 7.5;
      const sx = ny * fz - nz * fy;
      const sy = nz * fx - nx * fz;
      const sz = nx * fy - ny * fx;
      const sway = Math.sin(d.wobble) * 0.14;
      fx += sx * sway; fy += sy * sway; fz += sz * sway;
      const fl2 = Math.hypot(fx, fy, fz) || 1;
      fx /= fl2; fy /= fl2; fz /= fl2;

      const stepDist = d.speed * (0.4 + 0.6 * fl) * remaining;
      const npx = px + fx * stepDist;
      const npy = py + fy * stepDist;
      const npz = pz + fz * stepDist;

      triBarycentric(mesh, tri, npx, npy, npz, _nbary);
      const inside = _nbary[0]! >= 0 && _nbary[1]! >= 0 && _nbary[2]! >= 0;

      const minW = d.fromCut ? 0.6 : flow ? 0.74 : 1.05;
      const taperRate = flow ? 2.8 : 0.25;
      const paintFresh = flow ? Math.max(0.85, d.fresh) : d.fresh;
      // Swell at low points and leave finer threads between beads. The
      // existing walker still owns speed, gravity, detachment and transfer.
      const run = flow && DevFlags.rivulets;
      const bead = run ? 0.5 + 0.5 * Math.sin(d.wobble * 2.3 + d.age * 3.0) : 0;
      const radius = d.width * (0.32 + 0.15 * bead * bead + 0.14 * (1 - fl));
      const deposit = 0.76 + 0.24 * bead;

      if (inside) {
        const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
        const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
        const cov = clamp(d.volume * (flow ? 0.92 : 0.85), flow ? 0.22 : 0.15, 0.98);
        if (run) pool.paintRun(track.layer, u0, v0, u1, v1, radius, cov * deposit, paintFresh);
        else pool.paintStreak(track.layer, u0, v0, u1, v1, d.width, cov, paintFresh);
        if (!d.fromCut && track.gearCount > 0) this.gearStreak(track, d, px, py, pz, npx, npy, npz, cov);
        if (d.parcel?.ready) return;
        d.b0 = _nbary[0]!;
        d.b1 = _nbary[1]!;
        d.b2 = _nbary[2]!;
        d.volume -= stepDist * (flow ? 0.5 : 0.42);
        d.width = Math.max(minW, d.width - stepDist * taperRate);
        return;
      }

      // Crossed an edge: find the most-negative barycentric component to pick the exit edge.
      let edgeIdx = 0;
      let minB = _nbary[2]!; // edge 0 (v0-v1) corresponds to b2 < 0
      if (_nbary[0]! < minB) { minB = _nbary[0]!; edgeIdx = 1; } // edge 1 (v1-v2)
      if (_nbary[1]! < minB) { edgeIdx = 2; } // edge 2 (v2-v0)

      // Compute fraction along the step where it hit the edge, paint up to the edge cleanly.
      const startB = edgeIdx === 0 ? d.b2 : edgeIdx === 1 ? d.b0 : d.b1;
      const endB = edgeIdx === 0 ? _nbary[2]! : edgeIdx === 1 ? _nbary[0]! : _nbary[1]!;
      const denom = startB - endB;
      const frac = denom > 1e-6 ? clamp(startB / denom, 0.01, 1) : 1;
      const segDist = stepDist * frac;

      const cpx = px + fx * segDist;
      const cpy = py + fy * segDist;
      const cpz = pz + fz * segDist;
      triBarycentric(mesh, tri, cpx, cpy, cpz, _nbary);
      clampBarycentric(_nbary);

      const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
      const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
      const cov = clamp(d.volume * (flow ? 0.92 : 0.85), flow ? 0.22 : 0.15, 0.98);
      if (run) pool.paintRun(track.layer, u0, v0, u1, v1, radius, cov * deposit, paintFresh);
      else pool.paintStreak(track.layer, u0, v0, u1, v1, d.width, cov, paintFresh);
      if (!d.fromCut && track.gearCount > 0) this.gearStreak(track, d, px, py, pz, cpx, cpy, cpz, cov);
      if (d.parcel?.ready) return;
      d.volume -= segDist * (flow ? 0.5 : 0.42);
      d.width = Math.max(minW, d.width - segDist * taperRate);

      const nextTri = mesh.triAdj[tri * 3 + edgeIdx]!;
      if (nextTri < 0) {
        // Layered armor/vest/belt hem: hop onto an underlying or lower shell along gravity before detaching into air.
        const catchTri = findStepDownTri(mesh, tri, cpx, cpy, cpz, gx, gy, gz, flow ? SurfaceBloodTuning.lipReach : 0.065, _nbary, this.nearbyBonesFor(char, boneIdx));
        if (catchTri >= 0 && catchTri !== d.prevTri) {
          const catchBone = mesh.triBone[catchTri]!;
          if (flow && this.pours && isHumanoid && hipUpY > 0.55 && boneIdx <= 2 && (catchBone === 11 || catchBone === 14)) {
            const hl = Math.hypot(nx, nz);
            const ox = hl > 1e-3 ? (nx / hl) * 0.018 : nx * 0.018;
            const oz = hl > 1e-3 ? (nz / hl) * 0.018 : nz * 0.018;
            this.detachToWorld(bone, boneIdx, bindPos, cpx, cpy, cpz, d, track, clamp(d.volume * 0.48, 0.38, 0.68), ox, 0, oz);
            d.active = false;
            this.ends.hem++;
            return;
          }
          d.prevTri = tri;
          d.tri = catchTri;
          d.b0 = _nbary[0]!;
          d.b1 = _nbary[1]!;
          d.b2 = _nbary[2]!;
          remaining *= Math.max(0, 1 - frac);
          continue;
        }
        this.detachToWorld(bone, boneIdx, bindPos, cpx, cpy, cpz, d, track, clamp(d.volume * 0.48, 0.36, 0.68));
        d.active = false;
        this.ends.hem++;
        return;
      }
      if (nextTri === d.prevTri) {
        if (flow) {
          // A crease the flow folds back across: it runs on down the crease's far side if there is cloth below.
          const caught = findStepDownTri(mesh, tri, cpx, cpy, cpz, gx, gy, gz, SurfaceBloodTuning.lipReach, _nbary, this.nearbyBonesFor(char, boneIdx));
          if (caught >= 0 && caught !== tri && caught !== nextTri) {
            this.ends.caught++;
            d.prevTri = tri;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            remaining *= Math.max(0, 1 - frac);
            continue;
          }
        }
        // Valley crease: detach into a real falling blood drop.
        this.detachToWorld(bone, boneIdx, bindPos, cpx, cpy, cpz, d, track, clamp(d.volume * 0.48, 0.36, 0.68));
        d.active = false;
        this.ends.crease++;
        return;
      }

      const nextBone = mesh.triBone[nextTri]!;
      if (flow && this.pours && isHumanoid && hipUpY > 0.55 && boneIdx <= 2 && (nextBone === 11 || nextBone === 14)) {
        const hl = Math.hypot(nx, nz);
        const ox = hl > 1e-3 ? (nx / hl) * 0.018 : nx * 0.018;
        const oz = hl > 1e-3 ? (nz / hl) * 0.018 : nz * 0.018;
        this.detachToWorld(bone, boneIdx, bindPos, cpx, cpy, cpz, d, track, clamp(d.volume * 0.48, 0.38, 0.68), ox, 0, oz);
        d.active = false;
        this.ends.hem++;
        return;
      }

      // Seamlessly cross into `nextTri` by projecting the 3D crossing point onto `nextTri`'s corners.
      d.prevTri = tri;
      d.tri = nextTri;
      triBarycentric(mesh, nextTri, cpx, cpy, cpz, _nbary);
      clampBarycentric(_nbary);
      d.b0 = _nbary[0]!;
      d.b1 = _nbary[1]!;
      d.b2 = _nbary[2]!;
      remaining *= Math.max(0, 1 - frac);
    }
  }

  private readonly nearBones: number[] = [];

  /** Returns the wound bone plus its parent and direct rig children (reused buffer) so layered shells soak together. */
  private nearbyBonesFor(char: CharacterInstance, bone: number): readonly number[] {
    const out = this.nearBones;
    out.length = 0;
    const defs = char.rig.bones;
    out.push(bone);
    const parent = defs[bone]?.parent ?? -1;
    if (parent >= 0) {
      out.push(parent);
      const grand = defs[parent]?.parent ?? -1;
      if (grand >= 0) out.push(grand);
    }
    for (let i = 0; i < defs.length; i++) {
      if (defs[i]!.parent === bone) out.push(i);
    }
    return out;
  }

  /** Converts a detaching surface droplet into a pour-lip feed (when bloodFlow is on) or a direct falling world drop. */
  private detachToWorld(
    bone: THREE.Bone,
    boneIdx: number,
    bindPos: THREE.Vector3,
    px: number,
    py: number,
    pz: number,
    d: SurfaceDroplet,
    track: BodyTrack,
    amount: number,
    outX = 0,
    outY = 0,
    outZ = 0,
  ): void {
    const lx = px - bindPos.x + outX;
    const ly = py - bindPos.y + outY;
    const lz = pz - bindPos.z + outZ;
    if (d.parcel) {
      d.parcel.leave(_worldPos.set(lx, ly, lz).applyMatrix4(bone.matrixWorld));
      return;
    }
    if (this.pours && DevFlags.bloodFlow && track.char
      && this.pours.feed(track.char, bone, boneIdx, lx, ly, lz, amount, d.tier)) {
      this.dropletsDetached++;
      return;
    }
    _v.set(lx, ly, lz);
    _worldPos.copy(_v).applyMatrix4(bone.matrixWorld);
    _worldVel.set(this.flowRange(-0.18, 0.18), -0.4, this.flowRange(-0.18, 0.18));
    // The visible falling bead books its own stain. Only simulate a fallback when the FX budget is full.
    if (!this.blood.drip(_worldPos, _worldVel, d.detachedDropSize, this.localFlow ? this.flow.next : undefined)) {
      this.blood.droplet(_worldPos.x, _worldPos.y, _worldPos.z, _worldVel.x, _worldVel.y, _worldVel.z, 0.045 + 0.04 * d.detachedDropSize, this.localFlow ? this.flow.next() : undefined);
    }
    const now = this.ctx.time.elapsed;
    if (d.detachedDropSize >= 1 && now - this.lastSplashAudioAt >= 0.45) {
      const listener = this.ctx.player?.position;
      if (!listener || _worldPos.distanceToSquared(listener) <= 14 * 14) {
        this.lastSplashAudioAt = now;
        _splashOpts.pitch = 1.05 + (1.25 - 1.05) * this.cue();
        _splashOpts.localVariation = this.localCues;
        this.ctx.audio?.play('blood_splash', _splashOpts);
      }
    }
    this.dropletsDetached++;
  }

  /** Evicts the single lowest-priority active emitter across all tracked bodies (dead before living, lower tier, older). */
  private evictLowestGlobalEmitter(): boolean {
    let victimTrack: BodyTrack | null = null;
    let victimEm: BleedEmitter | null = null;
    for (let i = 0; i < this.bodies.length; i++) {
      const t = this.bodies[i]!;
      if (!t.active) continue;
      for (let j = 0; j < t.emitters.length; j++) {
        const e = t.emitters[j]!;
        if (!e.active) continue;
        if (!victimEm) {
          victimTrack = t;
          victimEm = e;
          continue;
        }
        const tDead = t.dead ? 1 : 0;
        const vDead = victimTrack!.dead ? 1 : 0;
        if (tDead > vDead
          || (tDead === vDead && e.tier < victimEm.tier)
          || (tDead === vDead && e.tier === victimEm.tier && e.started < victimEm.started)) {
          victimTrack = t;
          victimEm = e;
        }
      }
    }
    if (!victimEm || !victimTrack) return false;
    if (victimEm.spurtId > 0) this.spurts.stop(victimEm.spurtId);
    resetEmitter(victimEm);
    this.syncBloodLayer(victimTrack, this.maxActiveTier(victimTrack) / 3);
    return true;
  }

  /** Private deterministic PRNG for slice cut-edge runs so seeded Math.random runs elsewhere stay identical. */
  private sliceRand(lo: number, hi: number): number {
    let x = this.sliceRng | 0;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.sliceRng = x;
    return lo + ((x >>> 0) / 4294967296) * (hi - lo);
  }

  /** Ticks cut-edge emitters on active sliced halves: stays clean until ~0.4 s after split, then soaks rim & spawns streaks. */
  private updateSlices(now: number, pool: BloodSurfacePool): void {
    for (let ti = 0; ti < this.sliceTracks.length; ti++) {
      const track = this.sliceTracks[ti]!;
      if (!track.active) continue;
      if (pool.layerOf(track.token) !== track.layer) {
        this.dropSliceTrack(ti, false);
        continue;
      }

      let liveHalves = 0;
      for (let hi = 0; hi < track.halfCount; hi++) {
        const h = track.halves[hi];
        if (!h) continue;
        const gone = h.sinking >= 0 || h.vapor >= 0 || (!h.mesh.parent && !(h.ragRoot && h.ragRoot.parent));
        if (gone) {
          h.setBloodLayer(0);
          track.halves[hi] = null;
          for (const em of track.emitters) if (em.active && em.halfIdx === hi) em.active = false;
          for (const d of this.sliceDroplets) if (d.active && d.trackIdx === ti && d.halfIdx === hi) d.active = false;
        } else {
          liveHalves++;
        }
      }
      if (liveHalves === 0) {
        this.dropSliceTrack(ti, true);
        continue;
      }

      const mesh = track.mesh!;
      for (let ei = 0; ei < track.emitters.length; ei++) {
        const em = track.emitters[ei]!;
        if (!em.active) continue;
        const h = track.halves[em.halfIdx];
        if (!h) {
          em.active = false;
          continue;
        }
        const age = now - h.splitAt;
        if (age < em.startDelay) continue;
        if (age > em.startDelay + em.duration) {
          em.active = false;
          continue;
        }

        if (!em.soaked) {
          em.soaked = true;
          if (this.sliceGravity(track, h, em.bone, _sv3)) {
            _soak.radius = 0.036;
            _soak.amount = 0.96;
            _soak.fresh = 0.98;
            _soak.gx = _sv3.x;
            _soak.gy = _sv3.y;
            _soak.gz = _sv3.z;
            _soak.stretch = 1.15;
            pool.paintSoak(track.layer, mesh, em.tri, em.bx, em.by, em.bz, _soak, this.sliceNearbyBones(track, em.bone));
          }
          triBarycentric(mesh, em.tri, em.bx, em.by, em.bz, _bary);
          clampBarycentric(_bary);
          this.spawnSliceDroplet(ti, em.halfIdx, em.tri, _bary, 0.98);
          this.spawnSliceDroplet(ti, em.halfIdx, em.tri, _bary, 0.94);
          em.nextDrop = now + this.sliceRand(0.18, 0.36);
          continue;
        }

        if (now >= em.nextDrop) {
          const life = clamp((age - em.startDelay) / Math.max(0.01, em.duration));
          em.nextDrop = now + this.sliceRand(0.24, 0.48) * (1 + life * 1.6);
          triBarycentric(mesh, em.tri, em.bx, em.by, em.bz, _bary);
          clampBarycentric(_bary);
          this.spawnSliceDroplet(ti, em.halfIdx, em.tri, _bary, 0.94 * (1 - life * 0.35));
        }
      }
    }
  }

  /** Computes unit world gravity (0, -1, 0) pulled into `boneIdx`'s bind space for either a rigid or ragdolled half. */
  private sliceGravity(track: SliceTrack, h: SliceHalfHost, boneIdx: number, out: THREE.Vector3): boolean {
    if (boneIdx < 0 || boneIdx >= track.boneCount) return false;
    if (h.rag && h.ragBones) {
      const rb = h.ragBones[boneIdx];
      if (rb) {
        const me = rb.matrixWorld.elements;
        let gx = -me[1]!, gy = -me[5]!, gz = -me[9]!;
        const gl = Math.hypot(gx, gy, gz);
        if (gl < 1e-4) return false;
        out.set(gx / gl, gy / gl, gz / gl);
        return true;
      }
    }
    _sq.copy(h.mesh.quaternion).multiply(track.boneCutQuat[boneIdx]!).invert();
    out.set(0, -1, 0).applyQuaternion(_sq);
    const gl = out.length();
    if (gl < 1e-4) return false;
    out.divideScalar(gl);
    return true;
  }

  private sliceNearbyBones(track: SliceTrack, bone: number): readonly number[] {
    const out = this.nearBones;
    out.length = 0;
    const defs = track.rigBones;
    if (!defs) return out;
    out.push(bone);
    const parent = defs[bone]?.parent ?? -1;
    if (parent >= 0) {
      out.push(parent);
      const grand = defs[parent]?.parent ?? -1;
      if (grand >= 0) out.push(grand);
      // Include sibling bones (e.g. spine -> hips -> thighL/thighR) so waist blood runs down onto the trousers below.
      for (let i = 0; i < defs.length; i++) {
        if (defs[i]!.parent === parent && i !== bone) out.push(i);
      }
    }
    const childStart = out.length;
    for (let i = 0; i < defs.length; i++) {
      if (defs[i]!.parent === bone) out.push(i);
    }
    const childEnd = out.length;
    for (let ci = childStart; ci < childEnd; ci++) {
      const ch = out[ci]!;
      for (let i = 0; i < defs.length; i++) {
        if (defs[i]!.parent === ch) out.push(i);
      }
    }
    return out;
  }

  private spawnSliceDroplet(trackIdx: number, halfIdx: number, tri: number, bary: Float32Array, fresh: number): void {
    let slot: SliceDroplet | null = null;
    for (let i = 0; i < this.sliceDroplets.length; i++) {
      const k = (this.sliceDropCursor + i) % this.sliceDroplets.length;
      if (!this.sliceDroplets[k]!.active) {
        slot = this.sliceDroplets[k]!;
        this.sliceDropCursor = (k + 1) % this.sliceDroplets.length;
        break;
      }
    }
    if (!slot) {
      slot = this.sliceDroplets[this.sliceDropCursor]!;
      this.sliceDropCursor = (this.sliceDropCursor + 1) % this.sliceDroplets.length;
    }
    slot.active = true;
    slot.trackIdx = trackIdx;
    slot.halfIdx = halfIdx;
    slot.tri = tri;
    slot.prevTri = -1;
    let b0 = Math.max(0.05, bary[0]! + this.sliceRand(-0.18, 0.18));
    let b1 = Math.max(0.05, bary[1]! + this.sliceRand(-0.18, 0.18));
    let b2 = Math.max(0.05, bary[2]! + this.sliceRand(-0.18, 0.18));
    const sum = b0 + b1 + b2;
    slot.b0 = b0 / sum;
    slot.b1 = b1 / sum;
    slot.b2 = b2 / sum;
    slot.volume = this.sliceRand(1.5, 2.2);
    slot.speed = this.sliceRand(0.34, 0.52);
    slot.width = this.sliceRand(1.75, 2.6);
    slot.fresh = fresh;
    slot.wobble = this.sliceRand(0, Math.PI * 2);
    slot.stuck = 0;
    slot.age = 0;
    slot.maxAge = this.sliceRand(4.5, 8.0);
    slot.detachedDropSize = this.sliceRand(0.85, 1.2);
    slot.dripAt = -1;
    this.sliceDropletsSpawned++;
  }

  private stepSliceDroplet(d: SliceDroplet, dt: number, pool: BloodSurfacePool): void {
    const track = this.sliceTracks[d.trackIdx];
    const h = track?.halves[d.halfIdx];
    if (!track || !track.active || !h || !track.mesh || !track.bindPositions) {
      d.active = false;
      return;
    }
    d.age += dt;
    if (d.age >= d.maxAge || d.volume <= 0.05) {
      d.active = false;
      this.ends.spent++;
      return;
    }
    const flow = DevFlags.bloodFlow;
    const mesh = track.mesh;
    const bind = track.bindPositions;
    const pad = 0.075;
    const stepReach = 0.095;
    const sMin = h.side.min;
    const sMax = h.side.max;
    let remaining = dt;

    for (let hop = 0; hop < SurfaceBloodTuning.maxCrossingsPerStep && remaining > 1e-4; hop++) {
      const tri = d.tri;
      const boneIdx = mesh.triBone[tri]!;
      const bindPos = bind[boneIdx];
      if (!bindPos || !this.sliceGravity(track, h, boneIdx, _sv3)) {
        d.active = false;
        return;
      }
      const gx = _sv3.x, gy = _sv3.y, gz = _sv3.z;

      const nc = tri * 3;
      const nx = mesh.triNormal[nc]!, ny = mesh.triNormal[nc + 1]!, nz = mesh.triNormal[nc + 2]!;
      const nDotG = nx * gx + ny * gy + nz * gz;

      const tp = tri * 9;
      const px = mesh.triPos[tp]! * d.b0 + mesh.triPos[tp + 3]! * d.b1 + mesh.triPos[tp + 6]! * d.b2;
      const py = mesh.triPos[tp + 1]! * d.b0 + mesh.triPos[tp + 4]! * d.b1 + mesh.triPos[tp + 7]! * d.b2;
      const pz = mesh.triPos[tp + 2]! * d.b0 + mesh.triPos[tp + 5]! * d.b1 + mesh.triPos[tp + 8]! * d.b2;

      const tu = tri * 6;
      const u0 = mesh.triUv[tu]! * d.b0 + mesh.triUv[tu + 2]! * d.b1 + mesh.triUv[tu + 4]! * d.b2;
      const v0 = mesh.triUv[tu + 1]! * d.b0 + mesh.triUv[tu + 3]! * d.b1 + mesh.triUv[tu + 5]! * d.b2;

      // Overhang check: blood hanging on a downward-facing underside drips off into the air.
      if (nDotG > SurfaceBloodTuning.overhangDot && d.age > 0.1) {
        if (!flow) {
          this.detachSliceDrop(track, h, boneIdx, px, py, pz, d);
          d.active = false;
          this.ends.lip++;
          return;
        }
        if (d.dripAt < 0 || d.age - d.dripAt >= SurfaceBloodTuning.lipEvery) {
          d.dripAt = d.age;
          this.detachSliceDrop(track, h, boneIdx, px, py, pz, d);
          this.ends.lipDrips++;
          d.volume -= SurfaceBloodTuning.lipDrip;
          if (d.volume <= 0.2) {
            d.active = false;
            this.ends.lip++;
            return;
          }
          const caught = findStepDownTri(mesh, tri, px, py, pz, gx, gy, gz, stepReach, _nbary, this.sliceNearbyBones(track, boneIdx));
          if (caught >= 0 && caught !== tri) {
            this.ends.caught++;
            const tc = caught * 6;
            const cu = mesh.triUv[tc]! * _nbary[0]! + mesh.triUv[tc + 2]! * _nbary[1]! + mesh.triUv[tc + 4]! * _nbary[2]!;
            const cv = mesh.triUv[tc + 1]! * _nbary[0]! + mesh.triUv[tc + 3]! * _nbary[1]! + mesh.triUv[tc + 5]! * _nbary[2]!;
            pool.paintStreak(track.layer, cu, cv, cu, cv, d.width * 1.25, clamp(d.volume * 0.85, 0.25, 0.95), d.fresh);
            d.prevTri = -1;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            return;
          }
        }
      }

      let fx = gx - nx * nDotG;
      let fy = gy - ny * nDotG;
      let fz = gz - nz * nDotG;
      const fl = Math.hypot(fx, fy, fz);

      if (fl < SurfaceBloodTuning.flatFloor) {
        d.stuck += remaining;
        pool.paintStreak(track.layer, u0, v0, u0, v0, d.width * 1.25, Math.min(0.92, d.volume * 0.7), d.fresh);
        d.volume -= remaining * 0.25;
        if (d.stuck >= SurfaceBloodTuning.stallLife) {
          d.active = false;
          this.ends.pooled++;
        }
        return;
      }

      d.stuck = 0;
      fx /= fl; fy /= fl; fz /= fl;

      d.wobble += remaining * 7.5;
      const sx = ny * fz - nz * fy;
      const sy = nz * fx - nx * fz;
      const sz = nx * fy - ny * fx;
      const sway = Math.sin(d.wobble) * 0.14;
      fx += sx * sway; fy += sy * sway; fz += sz * sway;
      const fl2 = Math.hypot(fx, fy, fz) || 1;
      fx /= fl2; fy /= fl2; fz /= fl2;

      const stepDist = d.speed * (0.4 + 0.6 * fl) * remaining;
      const npx = px + fx * stepDist;
      const npy = py + fy * stepDist;
      const npz = pz + fz * stepDist;

      // Stay within this sliced half's cut geometry bounds; exiting the cut edge detaches a real falling drop.
      _sv.set(npx - bindPos.x, npy - bindPos.y, npz - bindPos.z).applyMatrix4(track.boneCutMat[boneIdx]!).sub(h.side.origin);
      if (
        _sv.x < sMin.x - pad || _sv.x > sMax.x + pad
        || _sv.y < sMin.y - pad || _sv.y > sMax.y + pad
        || _sv.z < sMin.z - pad || _sv.z > sMax.z + pad
      ) {
        this.detachSliceDrop(track, h, boneIdx, px, py, pz, d);
        d.active = false;
        this.ends.hem++;
        return;
      }

      triBarycentric(mesh, tri, npx, npy, npz, _nbary);
      const inside = _nbary[0]! >= 0 && _nbary[1]! >= 0 && _nbary[2]! >= 0;
      if (inside) {
        const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
        const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
        const cov = clamp(d.volume * 0.85, 0.2, 0.96);
        pool.paintStreak(track.layer, u0, v0, u1, v1, d.width, cov, d.fresh);
        d.b0 = _nbary[0]!;
        d.b1 = _nbary[1]!;
        d.b2 = _nbary[2]!;
        d.volume -= stepDist * 0.42;
        d.width = Math.max(0.95, d.width - stepDist * 0.2);
        return;
      }

      let edgeIdx = 0;
      let minB = _nbary[2]!;
      if (_nbary[0]! < minB) { minB = _nbary[0]!; edgeIdx = 1; }
      if (_nbary[1]! < minB) { edgeIdx = 2; }

      const startB = edgeIdx === 0 ? d.b2 : edgeIdx === 1 ? d.b0 : d.b1;
      const endB = edgeIdx === 0 ? _nbary[2]! : edgeIdx === 1 ? _nbary[0]! : _nbary[1]!;
      const denom = startB - endB;
      const frac = denom > 1e-6 ? clamp(startB / denom, 0.01, 1) : 1;

      const cpx = px + fx * stepDist * frac;
      const cpy = py + fy * stepDist * frac;
      const cpz = pz + fz * stepDist * frac;
      triBarycentric(mesh, tri, cpx, cpy, cpz, _nbary);
      clampBarycentric(_nbary);

      const u1 = mesh.triUv[tu]! * _nbary[0]! + mesh.triUv[tu + 2]! * _nbary[1]! + mesh.triUv[tu + 4]! * _nbary[2]!;
      const v1 = mesh.triUv[tu + 1]! * _nbary[0]! + mesh.triUv[tu + 3]! * _nbary[1]! + mesh.triUv[tu + 5]! * _nbary[2]!;
      pool.paintStreak(track.layer, u0, v0, u1, v1, d.width, clamp(d.volume * 0.85, 0.2, 0.96), d.fresh);
      d.volume -= stepDist * frac * 0.42;

      const nextTri = mesh.triAdj[tri * 3 + edgeIdx]!;
      if (nextTri < 0) {
        const catchTri = findStepDownTri(mesh, tri, cpx, cpy, cpz, gx, gy, gz, stepReach, _nbary, this.sliceNearbyBones(track, boneIdx));
        if (catchTri >= 0 && catchTri !== d.prevTri) {
          d.prevTri = tri;
          d.tri = catchTri;
          d.b0 = _nbary[0]!;
          d.b1 = _nbary[1]!;
          d.b2 = _nbary[2]!;
          remaining *= Math.max(0, 1 - frac);
          continue;
        }
        this.detachSliceDrop(track, h, boneIdx, cpx, cpy, cpz, d);
        d.active = false;
        this.ends.hem++;
        return;
      }
      if (nextTri === d.prevTri) {
        if (flow) {
          const caught = findStepDownTri(mesh, tri, cpx, cpy, cpz, gx, gy, gz, stepReach, _nbary, this.sliceNearbyBones(track, boneIdx));
          if (caught >= 0 && caught !== tri && caught !== nextTri) {
            this.ends.caught++;
            d.prevTri = tri;
            d.tri = caught;
            d.b0 = _nbary[0]!;
            d.b1 = _nbary[1]!;
            d.b2 = _nbary[2]!;
            remaining *= Math.max(0, 1 - frac);
            continue;
          }
        }
        this.detachSliceDrop(track, h, boneIdx, cpx, cpy, cpz, d);
        d.active = false;
        this.ends.crease++;
        return;
      }

      d.prevTri = tri;
      d.tri = nextTri;
      triBarycentric(mesh, nextTri, cpx, cpy, cpz, _nbary);
      clampBarycentric(_nbary);
      d.b0 = _nbary[0]!;
      d.b1 = _nbary[1]!;
      d.b2 = _nbary[2]!;
      remaining *= Math.max(0, 1 - frac);
    }
  }

  /** Detaches a slice-half surface streak into a falling world drop via the existing `BloodField` drip system. */
  private detachSliceDrop(track: SliceTrack, h: SliceHalfHost, boneIdx: number, px: number, py: number, pz: number, d: SliceDroplet): void {
    const bindPos = track.bindPositions?.[boneIdx];
    if (!bindPos) return;
    _v.set(px - bindPos.x, py - bindPos.y, pz - bindPos.z);
    if (h.rag && h.ragBones && h.ragBones[boneIdx]) {
      _worldPos.copy(_v).applyMatrix4(h.ragBones[boneIdx]!.matrixWorld);
    } else {
      _worldPos.copy(_v).applyMatrix4(track.boneCutMat[boneIdx]!).sub(h.side.origin).applyQuaternion(h.mesh.quaternion).add(h.mesh.position);
    }
    _worldVel.set(this.sliceRand(-0.16, 0.16), -0.45, this.sliceRand(-0.16, 0.16));
    // The visible falling bead books its own stain. Only simulate a fallback when the FX budget is full.
    if (!this.blood.drip(_worldPos, _worldVel, d.detachedDropSize, this.localFlow ? this.flow.next : undefined)) {
      this.blood.droplet(_worldPos.x, _worldPos.y, _worldPos.z, _worldVel.x, _worldVel.y, _worldVel.z, 0.045 + 0.04 * d.detachedDropSize, this.localFlow ? this.flow.next() : undefined);
    }
    this.dropletsDetached++;
  }

  /** Active tracked bodies count, for diagnostics and tests. */
  get activeBodies(): number {
    return this.byChar.size;
  }

  /** Total active bleeding emitters across all tracked bodies, for diagnostics and tests. */
  get activeEmitters(): number {
    let n = 0;
    for (let i = 0; i < this.bodies.length; i++) {
      const t = this.bodies[i]!;
      if (!t.active) continue;
      for (let j = 0; j < t.emitters.length; j++) if (t.emitters[j]!.active) n++;
    }
    return n;
  }

  /** Active bleeding emitters on one character, for diagnostics and tests. */
  activeEmittersOn(char: CharacterInstance): number {
    const idx = this.byChar.get(char);
    if (idx === undefined) return 0;
    const t = this.bodies[idx]!;
    let n = 0;
    for (let j = 0; j < t.emitters.length; j++) if (t.emitters[j]!.active) n++;
    return n;
  }

  /** True when `SurfaceBloodField` is actively walking streaks/pouring for `owner` this frame (within the near set). */
  isRunningFor(owner: THREE.Object3D): boolean {
    if (!DevFlags.bloodFlow || !this.pours) return false;
    const i = this.byRoot.get(owner);
    if (i === undefined) return false;
    const t = this.bodies[i]!;
    if (!t.near) return false;
    if (this.bodyDropCount[i]! > 0) return true;
    for (const em of t.emitters) if (em.active) return true;
    return false;
  }

  /** Active walking surface droplets count, for diagnostics and tests. */
  get activeDroplets(): number {
    let n = 0;
    for (const d of this.droplets) if (d.active) n++;
    return n;
  }

  /** Active tracked sliced bodies count, for diagnostics and tests. */
  get activeSlices(): number {
    return this.activeSliceTracks;
  }

  /** Active walking surface droplets on sliced halves, for diagnostics and tests. */
  get activeSliceDroplets(): number {
    let n = 0;
    for (const d of this.sliceDroplets) if (d.active) n++;
    return n;
  }

  clear(): void {
    this.sweep.clear();
    for (let i = 0; i < this.bodies.length; i++) {
      if (this.bodies[i]!.active) this.dropTrack(i, false);
    }
    for (const d of this.droplets) d.active = false;
    this.byChar.clear();
    this.byRoot.clear();
    this.dropCursor = 0;
    for (let i = 0; i < this.sliceTracks.length; i++) {
      if (this.sliceTracks[i]!.active) this.dropSliceTrack(i, false);
    }
    for (const d of this.sliceDroplets) d.active = false;
    this.bySliceToken.clear();
    this.sliceDropCursor = 0;
    this.activeSliceTracks = 0;
    this.sliceRng = 0x51a7e9c3;
    this.soak.seed(SOAK_SEED);
    this.flow.seed(FLOW_SEED);
    this.cues.seed(CUE_SEED);
    this.dropletsSpawned = 0;
    this.dropletsDetached = 0;
    this.spurtsStarted = 0;
    this.sliceDropletsSpawned = 0;
    this.lastWoundAudioAt = -10;
    this.lastSingleSprayAt = -10;
    this.lastDribbleAudioAt = -10;
    this.lastSplashAudioAt = -10;
    this.walkAcc = 0;
    this.rankAt = -10;
    this.bodyDropCount.fill(0);
    this.gear.clear();
    this.pool?.clear();
  }
}
