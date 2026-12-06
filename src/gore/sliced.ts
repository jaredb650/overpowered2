/**
 * The sword's signature. A slice replaces the character with two rigid meshes cut by the swing plane.
 * For a moment nothing moves, then the top slides off along the cut. That small delay is the whole effect.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type EmitterHandle } from '../core/contracts';
import { groups } from '../physics/Physics';
import { rand } from '../core/math';
import type { BloodField } from './blood';
import type { ImpactEvents } from './impacts';
import { cutInterior, cutMesh, weldTable, type BoneCrossing, type CavityOptions, type CutSide } from './cut';
import { RagTuning } from './rag';
import { rigInfo } from './rigInfo';
import { sear, type Sear } from './sear';
import { TrailTuning, type GibTrail, type Ribbon } from './trail';
import { burnTint, FireTuning, type BurningPiece } from './fire';
import { cookable } from './cooked';
import { ARCHETYPES } from '../characters/archetypes';
import { DevFlags } from '../core/devflags';
import { HumanoidBone as HB } from '../characters/rig';
import { Organ } from '../characters/anatomy/build';
import type { OrganKind } from './organs';

const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

/** `?sliceinsides=0` disables open-cavity real internals and reverts to flat caps, for before/after diffs. */
const SLICE_INSIDES_DEFAULT = !(typeof location !== 'undefined' && new URLSearchParams(location.search).get('sliceinsides') === '0');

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
  plan: SliceSpillPlan;
  upper: Half;
  lower: Half;
  point: THREE.Vector3;
  normal: THREE.Vector3;
  slide: THREE.Vector3;
  scale: number;
  headRadius: number;
  burn: number;
  seed: number;
}

interface PendingSpill {
  fired: boolean;
  event: SliceSpillEvent;
}

export const SliceTuning = {
  /**
   * Halves and broken trunk pieces kept (torso.ts). Past this the oldest sinks, but only once it has lain `minShown`
   * seconds: a crowd blown up in one go keeps every piece in sight a while. Past `hardCap` the oldest go whatever.
   */
  maxHalves: 28,
  minShown: 8,
  hardCap: 44,
  /** Seconds the two halves hang together before the upper one lets go. */
  holdSeconds: 0.14,
  /** Speed along the cut once it lets go, m/s. */
  slideSpeed: 1.9,
  /** Speed apart across the cut, m/s. */
  partSpeed: 0.55,
  /** Share of gravity during the hold. */
  holdGravity: 0.12,
  calmSpeed: 0.3,
  settle: 0.5,
  maxSimTime: 7,
  sinkSeconds: 2.2,
  density: 900,
  /** Enable open-cavity real internals + delayed organ/gut/brain spill (`?sliceinsides=0` disables). */
  insides: SLICE_INSIDES_DEFAULT,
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
const _up = new THREE.Vector3(0, 1, 0);
const _tint = new THREE.Color();
const IDENTITY = new THREE.Matrix4();

/** A half or a trunk piece. It can burn (`BurningPiece`: gore/fire.ts), drawn charred by its instance colour. */
export class Half implements BurningPiece {
  body: RAPIER.RigidBody | null = null;
  emitter: EmitterHandle | null = null;
  /** Real clipped internal anatomy child mesh (skeleton, organs, bowel, skull/jaw/teeth) when open-cavity slicing ran. */
  interior: THREE.InstancedMesh | null = null;
  /** Shared delayed spill trigger fired once when `releaseAt` elapses. */
  spill: PendingSpill | null = null;
  calm = 0;
  age = 0;
  releaseAt = 0;
  sinking = -1;
  pooled = false;
  born = 0;
  /** A trunk piece's geometry belongs to its archetype's kit, so it is never disposed with the piece. */
  shared = false;
  speed = 0;
  /** World time this half may next be heard landing. */
  nextThud = 0;
  /** A thrown trunk piece: the ribbon of blood it trails from its torn face while it flies (trail.ts). */
  ribbon: Ribbon | null = null;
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
  /** 0..1 char: the body's when it was cut, and on from there if it is burning. */
  burn = 0;
  /** A piece of a machine's hull: it sparks, and has no blood in it. */
  scrap = false;
  /** Whether Rapier CCD is currently enabled on `body` (turned off once speed slows below 4 m/s). */
  ccd = false;
  /** Stake pins attached to this half so waking a frozen pinned half restores its joints. */
  readonly pins: { local: THREE.Vector3; anchor: THREE.Vector3 }[] = [];
  constructor(readonly mesh: THREE.Mesh, readonly side: CutSide) {}

  get root(): THREE.Object3D {
    return this.mesh;
  }
  get min(): THREE.Vector3 {
    return this.side.min;
  }
  get max(): THREE.Vector3 {
    return this.side.max;
  }
  /** Burnt past the soot line: it has no blood left to spray, trail or pool. */
  get dry(): boolean {
    return this.burn >= FireTuning.sootFrom;
  }

  /** Only a piece made to burn (`SliceField.meshFor`) has a colour to write it in. */
  setBurn(amount: number): void {
    const mesh = this.mesh as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    this.burn = amount;
    burnTint(_tint, amount, 0, this.born);
    mesh.setColorAt(0, _tint);
    mesh.instanceColor!.needsUpdate = true;
    if (this.interior) {
      this.interior.setColorAt(0, _tint);
      this.interior.instanceColor!.needsUpdate = true;
    }
  }
}

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _o = new THREE.Vector3();
const _d = new THREE.Vector3();
const _inv = new THREE.Quaternion();
const _vec = { x: 0, y: 0, z: 0 };
const _lv = { x: 0, y: 0, z: 0 };
const HALF_CCD_SPEED = 4.0;
const HALF_CCD_SPEED_SQ = HALF_CCD_SPEED * HALF_CCD_SPEED;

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

/** Builds cavity options with a bone-proximity `shouldOpen` predicate so trunk/cranium open while limbs/neck stay solid. */
function buildCavityOptions(char: CharacterInstance): { cavity: CavityOptions; headCenter?: THREE.Vector3; headRadius?: number } {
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

  const hm = char.bones[HB.head]!.matrixWorld.elements;
  const headUp = new THREE.Vector3(hm[4]!, hm[5]!, hm[6]!);
  if (headUp.lengthSq() < 1e-6) headUp.copy(head).sub(neck);
  headUp.normalize();
  const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
  const jawPos = head.clone().addScaledVector(headUp, 0.01 * scale);
  const headCenter = head.clone().addScaledVector(headUp, headRadius * 0.85);
  const craniumRadius = headRadius * 1.65;
  const craniumDistSq = craniumRadius * craniumRadius;

  const spineDir = spine.clone().sub(hips);
  if (spineDir.lengthSq() < 1e-6) spineDir.set(0, 1, 0);
  else spineDir.normalize();
  const pelvisBot = hips.clone().addScaledVector(spineDir, -0.09 * scale);
  const neckLower = chest.clone().lerp(neck, 0.52);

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

export class SliceField {
  private halves: Half[] = [];
  private capMaterial: THREE.Material | null = null;
  private cavityWallMaterial: THREE.Material | null = null;
  private interiorMaterial: THREE.Material | null = null;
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
  /** Fired once per cut when `releaseAt` elapses (after the 0.14 s pause) so gore spills guts, organs, and brain halves. */
  onSpill: ((event: SliceSpillEvent) => void) | null = null;
  /** Fired when a half starts sinking or is removed so hanging gut ropes drop cleanly instead of floating. */
  onDrop: ((owner: THREE.Object3D) => void) | null = null;

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly impacts: ImpactEvents, private readonly trail: GibTrail | null = null) {}

  get count(): number {
    return this.halves.length;
  }

  /** Number of live (not sinking, not vaporizing) halves that carry real interior anatomy. */
  get interiorCount(): number {
    let n = 0;
    for (const h of this.halves) if (h.interior && h.sinking < 0 && h.vapor < 0) n++;
    return n;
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
    this.capMaterial = this.ctx.render.materials?.patch ? this.ctx.render.materials.patch(m) ?? m : m;
    return this.capMaterial;
  }

  /** BackSide glistening dark crimson lining for open body/head cavities so zero sky/background leaks through at any angle. */
  private cavityWall(): THREE.Material {
    if (this.cavityWallMaterial) return this.cavityWallMaterial;
    const m = new THREE.MeshPhysicalMaterial({
      color: 0x240405,
      roughness: 0.26,
      metalness: 0,
      clearcoat: 0.85,
      clearcoatRoughness: 0.22,
      emissive: new THREE.Color(0x120203),
      side: THREE.BackSide,
      polygonOffset: true,
      polygonOffsetFactor: 1.5,
      polygonOffsetUnits: 2,
    });
    cookable(m);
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
  private meshFor(side: CutSide, skin: THREE.Material, burn: number): THREE.Mesh {
    const mats = side.hasCavity ? [skin, this.cap(), this.cavityWall()] : [skin, this.cap()];
    const mesh = new THREE.InstancedMesh(side.geometry, mats, 1);
    mesh.setMatrixAt(0, IDENTITY);
    mesh.setColorAt(0, burnTint(_tint, burn, 0, this.ctx.time.elapsed));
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
    const { fx } = this.ctx;
    const made = this.halves.length;
    const geometry = char.bakePose();
    const n = _v.copy(normal).normalize().clone();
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
      });
      interiorMs += performance.now() - intBakeStart;
      if (!interiorGeo) lod = 'flat';
    }

    const cavityInfo = interiorGeo ? buildCavityOptions(char) : null;
    const useBones = !machine && !interiorGeo;
    let result = cutMesh(geometry, cutPoint, n, useBones ? this.crossings(char, cutPoint, n) : [], weld, undefined, cavityInfo?.cavity);
    if (result.above.length === 0 || result.below.length === 0) {
      // The swing plane missed the mesh. A sword kill must still cut, so move the plane onto the body.
      const hips = _o.setFromMatrixPosition(char.bones[0]!.matrixWorld).clone();
      hips.y += char.rig.height * 0.1;
      cutPoint = hips;
      const nextRegion = classifySliceRegion(char, cutPoint, n);
      const nextPlan = planSliceSpill(nextRegion, organsGone, { machine, vaporize: damage.vaporize, burn });
      if (interiorGeo && (nextPlan.skipOrgans !== spillPlan.skipOrgans || nextPlan.skipBrain !== spillPlan.skipBrain)) {
        interiorGeo.dispose();
        const rebakeStart = performance.now();
        interiorGeo = char.bakeInteriorPose!({
          far: lod === 'far',
          skipOrgans: nextPlan.skipOrgans,
          skipBrain: nextPlan.skipBrain,
        });
        interiorMs += performance.now() - rebakeStart;
      }
      region = nextRegion;
      spillPlan = nextPlan;
      result = cutMesh(geometry, cutPoint, n, !machine && !interiorGeo ? this.crossings(char, cutPoint, n) : [], weld, undefined, interiorGeo ? cavityInfo?.cavity : undefined);
    }

    let interiorAbove: (THREE.BufferGeometry | null)[] | null = null;
    let interiorBelow: (THREE.BufferGeometry | null)[] | null = null;
    let interiorTris = 0;
    if (interiorGeo && result.above.length > 0 && result.below.length > 0) {
      const intCutStart = performance.now();
      const cutInt = cutInterior(interiorGeo, cutPoint, n, result, {
        headCenter: cavityInfo?.headCenter,
        headRadius: cavityInfo?.headRadius,
      });
      interiorAbove = cutInt.above;
      interiorBelow = cutInt.below;
      interiorTris = cutInt.triangles;
      interiorMs += performance.now() - intCutStart;
    }
    interiorGeo?.dispose();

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
    const slide = _v2.set(0, -1, 0).addScaledVector(n, n.y);
    if (slide.lengthSq() < 0.02) slide.copy(damage.dir).addScaledVector(n, -damage.dir.dot(n));
    if (slide.lengthSq() < 1e-4) slide.set(1, 0, 0);
    slide.normalize();
    const aboveIsUpper = result.above[0]!.origin.y >= result.below[0]!.origin.y;

    const skin = char.skinMaterial;
    const aboveStart = this.halves.length;
    result.above.forEach((side, i) => this.spawn(side, skin, slide, n, 1, damage, aboveIsUpper && i === 0, burn, machine, interiorAbove?.[i] ?? null));
    const belowStart = this.halves.length;
    result.below.forEach((side, i) => this.spawn(side, skin, slide, n, -1, damage, !aboveIsUpper && i === 0, burn, machine, interiorBelow?.[i] ?? null));
    const pieces = this.halves.slice(made);

    const hasSpill = spillPlan.organs.length > 0 || spillPlan.hangRopes > 0 || spillPlan.spillRopes > 0 || spillPlan.brains > 0 || spillPlan.meatScraps > 0;
    if (hasSpill && SliceTuning.insides && DevFlags.underSkin) {
      const upperHalf = aboveIsUpper ? this.halves[aboveStart]! : this.halves[belowStart]!;
      const lowerHalf = aboveIsUpper ? this.halves[belowStart]! : this.halves[aboveStart]!;
      const scale = char.rig.height / 1.85;
      const headRadius = char.rig.bones[HB.head]?.hit?.radius ?? 0.11 * scale;
      const pending: PendingSpill = {
        fired: false,
        event: {
          plan: spillPlan,
          upper: upperHalf,
          lower: lowerHalf,
          point: cutPoint.clone(),
          normal: n.clone(),
          slide: slide.clone(),
          scale,
          headRadius,
          burn,
          seed: this.spillSerial++,
        },
      };
      upperHalf.spill = pending;
      lowerHalf.spill = pending;
    }

    const at = _o.copy(cutPoint);
    if (machine) {
      fx.sparks(at, n, 14, 0xffd080);
      fx.sparks(at, _d.copy(n).negate(), 14, 0xffd080);
      if (damage.vaporize) this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
      this.ctx.audio?.play('impact_armor', { position: at, volume: 0.9, pitch: 0.85 });
    } else if (burn >= FireTuning.sootFrom && !damage.vaporize) {
      // Cooked through: the blade opens dry, dark meat. A breath of ash where it passed, and nothing runs.
      fx.embers(at, 4, 0.3);
    } else if (damage.vaporize) {
      // Cauterized: no blood, a spit of molten sparks along the cut and a flash.
      fx.sparks(at, n, 14, 0xffb060);
      fx.sparks(at, _d.copy(n).negate(), 14, 0xffb060);
      this.ctx.render.lights?.flash(at, 0xffa860, 4, 5, 0.25);
    } else {
      fx.bloodJet(at, _d.copy(damage.dir), 0.5);
      // What the blade carried off: a fan the way it cut, and a line of drops flung off it.
      this.blood.fan(at, damage.dir, 1.25);
      this.blood.castOff(at, damage.dir, 0.9 + Math.random() * 0.6);
      this.blood.splatterAlong(at, damage.dir, 5, 7, 0.6);
      this.blood.spray(at, damage.dir, 10, 9, 0.5, 0.12);
    }
    this.enforce();
    return pieces;
  }

  private spawn(
    side: CutSide, skin: THREE.Material, slide: THREE.Vector3, n: THREE.Vector3, sign: number,
    damage: DamageInfo, upper: boolean, char = 0, machine = false, interiorGeo: THREE.BufferGeometry | null = null,
  ): void {
    const { R, world } = this.ctx.physics;
    const cap = machine ? this.wreckCap() : this.cap();
    // A half is placed unturned at its origin, so the cut lies through its cap's centre along `n` in its own frame too.
    const burn = damage.vaporize ? sear(skin, cap, n, side.capCenter) : null;
    const mesh = burn ? new THREE.Mesh(side.geometry, burn.materials) : machine ? new THREE.Mesh(side.geometry, [skin, cap]) : this.meshFor(side, skin, char);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(side.origin);
    side.geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), side.max.length());
    this.ctx.render.scene.add(mesh);

    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(side.origin.x, side.origin.y, side.origin.z)
        .setGravityScale(SliceTuning.holdGravity * RagTuning.gravityScale)
        .setLinearDamping(0.1)
        .setAngularDamping(0.6)
        .setCcdEnabled(true),
    );
    const collider = R.ColliderDesc.convexHull(side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(side.max.x, 0.015), Math.max(side.max.y, 0.015), Math.max(side.max.z, 0.015));
    world.createCollider(
      collider
        .setDensity(SliceTuning.density)
        .setFriction(0.7)
        .setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
      body,
    );
    const half = new Half(mesh, side);
    half.born = this.ctx.time.elapsed;
    half.body = body;
    half.ccd = true;
    half.burn = burn ? 0 : char;
    half.scrap = machine;
    half.releaseAt = this.ctx.time.elapsed + SliceTuning.holdSeconds;
    if (interiorGeo && !burn && !machine) {
      const im = new THREE.InstancedMesh(interiorGeo, this.interiorMat(), 1);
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
    if (upper) half.slide.copy(slide).multiplyScalar(SliceTuning.slideSpeed);
    half.slide.addScaledVector(n, sign * SliceTuning.partSpeed);
    half.slide.addScaledVector(damage.dir, 0.4);
    if (burn) {
      half.sear = burn;
      half.vapor = this.ctx.time.elapsed;
      half.vaporFor = rand(SliceTuning.vapor.seconds[0], SliceTuning.vapor.seconds[1]);
      // It burns away before it would bleed or pool.
      half.pooled = true;
    } else if (machine) {
      half.pooled = true;
      half.emitter = this.ctx.fx.attachEmitter(mesh, 'sparkTrail', side.capCenter, 2.2) ?? null;
    } else if (half.dry) half.pooled = true;
    else half.emitter = this.ctx.fx.attachEmitter(mesh, 'stumpSpray', side.capCenter, 3.5) ?? null;
    this.halves.push(half);
  }

  /**
   * A broken piece of a trunk (torso.ts), thrown from where it sits at `p`, `q`. Its geometry is the kit's and stays. `v`
   * is at full gravity: under the tempo dial it is slowed by its square root, as a limb's throw is, so it lands as far.
   */
  throwPiece(side: CutSide, skin: THREE.Material, p: THREE.Vector3, q: THREE.Quaternion, v: THREE.Vector3, spin: number, burn = 0, cap: THREE.Material | null = null): Half {
    const { R, world } = this.ctx.physics;
    const mesh = cap ? new THREE.Mesh(side.geometry, [skin, cap]) : this.meshFor(side, skin, burn);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.position.copy(p);
    mesh.quaternion.copy(q);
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
    const collider = R.ColliderDesc.convexHull(side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(side.max.x, 0.015), Math.max(side.max.y, 0.015), Math.max(side.max.z, 0.015));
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

  /**
   * Draws one piece out of sight for a frame, so the programs a cut piece is drawn with (the skin's unskinned variant, the
   * cut face, the cavity backside lining, and the internal anatomy material) compile at load and not on the first slice.
   */
  private warmedInsides = false;

  warm(side: CutSide, skin: THREE.Material): void {
    // And the burning copies (sear.ts), so the energy blade's first cut does not compile them mid-swing.
    const burn = sear(skin, this.cap(), _up, side.capCenter);
    const meshes: { mesh: THREE.Mesh; disposeGeo?: THREE.BufferGeometry; isBurn?: boolean }[] = [
      { mesh: this.meshFor(side, skin, 0) },
      { mesh: new THREE.Mesh(side.geometry, burn.materials), isBurn: true },
    ];
    if (SliceTuning.insides && !this.warmedInsides) {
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
      const wallGeo = makeDummy();
      const wall = new THREE.InstancedMesh(wallGeo, this.cavityWall(), 1);
      wall.setMatrixAt(0, IDENTITY);
      wall.setColorAt(0, burnTint(_tint, 0, 0, 0));
      const intGeo = makeDummy();
      const intM = new THREE.InstancedMesh(intGeo, this.interiorMat(), 1);
      intM.setMatrixAt(0, IDENTITY);
      intM.setColorAt(0, burnTint(_tint, 0, 0, 0));
      meshes.push({ mesh: wall, disposeGeo: wallGeo }, { mesh: intM, disposeGeo: intGeo });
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
        if (h.sinking >= 0 || h.vapor >= 0 || h.body || this.inView(h.mesh.position, 1)) continue;
        this.remove(h);
        this.halves.splice(i--, 1);
        live--;
      }
    }
    for (let i = 0; i < this.halves.length && live > SliceTuning.maxHalves; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      if (now - h.born < SliceTuning.minShown && live <= SliceTuning.hardCap) break;
      this.freeze(h);
      this.onDrop?.(h.mesh);
      h.mesh.matrixAutoUpdate = true;
      h.sinking = this.ctx.time.elapsed;
      live--;
    }
  }

  private freeze(h: Half): void {
    if (h.body) this.ctx.physics.world.removeRigidBody(h.body);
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

  private nextEnforce = 0;

  update(dt: number): void {
    const now = this.ctx.time.elapsed;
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
          h.mesh.position.y -= dt * 0.5;
        }
        continue;
      }
      if (h.vapor >= 0 && this.burnAway(h, now)) {
        this.remove(h);
        this.halves.splice(i, 1);
        continue;
      }
      const body = h.body;
      if (!body) continue;
      if (h.releaseAt > 0 && now >= h.releaseAt) {
        h.releaseAt = 0;
        // Halves of a body fall the way a body does, on the tempo dial.
        body.setGravityScale(RagTuning.gravityScale, true);
        body.setLinvel(h.slide, true);
        if (h.spill && !h.spill.fired) {
          h.spill.fired = true;
          this.onSpill?.(h.spill.event);
        }
        h.spill = null;
      }
      body.translation(h.p);
      body.rotation(h.q);
      body.linvel(h.v);
      const speed = h.v.length();
      if (h.ccd && h.releaseAt === 0 && speed < HALF_CCD_SPEED) {
        body.enableCcd(false);
        h.ccd = false;
      }
      if (!h.scrap) h.nextThud = this.impacts.land('body', (h.speed - speed) * heard, h.speed * heard, h.p, h.nextThud);
      h.speed = speed;
      // From its torn face, which is where a piece of a trunk bleeds.
      if (h.ribbon && speed > TrailTuning.minSpeed && now - h.born < TrailTuning.seconds) {
        this.trail!.feed(h.ribbon, h, _v.copy(h.side.capCenter).applyQuaternion(h.q).add(h.p), h.v);
      }
      h.mesh.position.copy(h.p);
      h.mesh.quaternion.copy(h.q);
      h.age += dt;
      if (h.v.lengthSq() < t.calmSpeed * t.calmSpeed && h.releaseAt === 0) h.calm += dt;
      else h.calm = 0;
      // A burning half floats until it is gone.
      if (h.vapor < 0 && (h.calm > t.settle || h.age > t.maxSimTime)) this.freeze(h);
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
    if (k > 0.2) h.mesh.castShadow = false;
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
    this.freeze(h);
    this.onDrop?.(h.mesh);
    if (h.spill) {
      h.spill.fired = true;
      h.spill = null;
    }
    if (h.interior) {
      h.interior.removeFromParent();
      h.interior.dispose();
      h.interior.geometry.dispose();
      h.interior = null;
    }
    h.mesh.removeFromParent();
    // An instanced mesh of one owns two GPU buffers (its matrix and its colour) that only its own dispose frees: left
    // out, every half and trunk piece ever made kept both (the leak soak: three buffers and three vertex arrays a kill).
    (h.mesh as Partial<THREE.InstancedMesh>).dispose?.();
    if (h.sear) for (const m of h.sear.materials) m.dispose();
    if (!h.shared) h.side.geometry.dispose();
  }

  /** Ray against each half's local bounding box. Halves are too irregular to bother with more. */
  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, point: THREE.Vector3, normal: THREE.Vector3): Half | null {
    let best = maxDist;
    let found: Half | null = null;
    for (let i = 0; i < this.halves.length; i++) {
      const h = this.halves[i]!;
      if (h.sinking >= 0) continue;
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
    if (h.body || h.sinking >= 0) return;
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
    const collider = R.ColliderDesc.convexHull(h.side.hull)
      ?? R.ColliderDesc.cuboid(Math.max(h.side.max.x, 0.015), Math.max(h.side.max.y, 0.015), Math.max(h.side.max.z, 0.015));
    world.createCollider(
      collider.setDensity(SliceTuning.density).setFriction(0.7).setRestitution(0.03)
        .setCollisionGroups(groups(CG.Ragdoll, CG.World | CG.Ragdoll | CG.Gib)),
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

  damage(handle: unknown, point: THREE.Vector3, impulse: THREE.Vector3): void {
    if (!(handle instanceof Half)) return;
    this.wake(handle, true);
    if (handle.body && !handle.ccd) {
      handle.body.enableCcd(true);
      handle.ccd = true;
    }
    handle.body?.applyImpulseAtPoint(impulse, point, true);
  }

  /** Every piece sinks away now: the floor is being cleared. */
  dismiss(): void {
    for (const h of this.halves) {
      if (h.sinking >= 0 || h.vapor >= 0) continue;
      this.freeze(h);
      this.onDrop?.(h.mesh);
      h.mesh.matrixAutoUpdate = true;
      h.sinking = this.ctx.time.elapsed;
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
      const p = h.mesh.position;
      const dx = p.x - at.x;
      const dz = p.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d > radius + 0.25 || p.y < at.y - 0.4 || p.y > at.y + 1.6) continue;
      const closing = d > 1e-3 ? (vx * dx + vz * dz) / d : speed;
      if (closing <= 0.3) continue;
      if (!h.body) {
        this.wake(h);
        n++;
      }
      const body = h.body;
      if (!body) continue;
      // One way only, as for a body: speed away from the walker up to a ceiling, never taken off.
      const want = Math.min(4.5, 0.8 + closing * 0.5);
      const v = body.linvel(_lv as never) as unknown as { x: number; y: number; z: number };
      const ux = d > 1e-3 ? dx / d : vx / speed;
      const uz = d > 1e-3 ? dz / d : vz / speed;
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
      if (h.body || h.sinking >= 0 || h.vapor >= 0) continue;
      const p = h.mesh.position;
      if (p.x < lo.x - 0.3 || p.x > hi.x + 0.3 || p.z < lo.z - 0.3 || p.z > hi.z + 0.3 || p.y < lo.y || p.y > hi.y + 0.8) continue;
      this.wake(h);
      n++;
    }
    return n;
  }

  pin(handle: unknown, point: THREE.Vector3, anchor: THREE.Vector3): void {
    if (!(handle instanceof Half) || handle.vapor >= 0 || handle.sinking >= 0) return;
    this.wake(handle);
    const body = handle.body;
    if (!body) return;
    const { R, world, anchorBody } = this.ctx.physics;
    const local = _v.copy(point).sub(handle.mesh.position).applyQuaternion(_inv.copy(handle.mesh.quaternion).conjugate()).clone();
    const pinAnchor = anchor.clone();
    handle.pins.push({ local, anchor: pinAnchor });
    const joint = world.createImpulseJoint(R.JointData.spherical(local, pinAnchor), body, anchorBody, true);
    joint.setContactsEnabled(false);
  }

  clear(): void {
    for (const h of this.halves) this.remove(h);
    this.halves = [];
    this.nextEnforce = 0;
    this.sliceFrame = -1;
    this.slicesThisFrame = 0;
  }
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
