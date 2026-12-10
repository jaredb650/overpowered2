/**
 * The banana peel's cut, worked out a stage at a time (`SliceField.precut` with `sliceOpts.hinge`; a kill with no precut
 * runs every stage at once): his body baked as he stands, cut across his waist, the kill's plane through the top alone,
 * the pieces sorted and joined, the lip turned out, and the arm on each top weighed so it can hang loose. And the arms'
 * own sum, done each frame without allocating: each arm vertex placed by the two bodies of its arm (`deformLimb`).
 */
import * as THREE from 'three';
import type { CharacterInstance } from '../core/contracts';
import { HumanoidBone } from '../characters/rig';
import { Organ } from '../characters/anatomy/build';
import { cutInterior, cutMesh, weldTable, type BoneCrossing, type CavityOptions, type CutResult, type CutSide } from './cut';
import { flareCut, lineCavity, mergeSides, PeelTuning, peelSideOf, regionNear, ribCrossings } from './peel';

const ARM_L: ReadonlySet<string> = new Set(['armL', 'forearmL', 'handL']);
const ARM_R: ReadonlySet<string> = new Set(['armR', 'forearmR', 'handR']);
/** Each side's arm bones: upper arm, forearm, hand. */
const ARM_BONES = [
  [HumanoidBone.upperArmL, HumanoidBone.foreArmL, HumanoidBone.handL],
  [HumanoidBone.upperArmR, HumanoidBone.foreArmR, HumanoidBone.handR],
] as const;
const TORSO_BONES = [HumanoidBone.hips, HumanoidBone.spine, HumanoidBone.chest, HumanoidBone.neck, HumanoidBone.head];

/** How softly an arm vertex near the shoulder or elbow is shared between its bones: metres of surface distance. */
const BLEND = 0.015;
/** A vertex that moves less than this share with the arm is left out of it. */
const MIN_WEIGHT = 0.03;

/** The frame a peel is cut in: the kill's plane, the hinge's centre on it, his trunk's up, level across him to the first top. */
export interface PeelFrame {
  readonly point: THREE.Vector3;
  readonly n: THREE.Vector3;
  readonly centre: THREE.Vector3;
  readonly up: THREE.Vector3;
  readonly out: THREE.Vector3;
}

/**
 * The peel's frame from his pose now, or null when it cannot be cut (not a man's rig, cut at the waist or chest already,
 * a plane square to his trunk). The hinge's centre: `at`, or on his trunk's line at the kill point's height kept in his
 * belly (between his spine bone and his chest bone); either way on the cut plane.
 */
export function peelFrame(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3, at: THREE.Vector3 | null): PeelFrame | null {
  if (char.rig.bones[HumanoidBone.spine]?.name !== 'spine' || char.severed.has('abdomen') || char.severed.has('chest')) return null;
  char.root.updateMatrixWorld(true);
  const n = normal.clone().normalize();
  const pos = (b: number) => new THREE.Vector3().setFromMatrixPosition(char.bones[b]!.matrixWorld);
  const hips = pos(HumanoidBone.hips);
  const spine = pos(HumanoidBone.spine);
  const chest = pos(HumanoidBone.chest);
  const up = pos(HumanoidBone.neck).sub(hips).normalize();
  const out = n.clone().addScaledVector(up, -n.dot(up));
  if (out.lengthSq() < 0.09) return null;
  out.normalize();
  const centre = new THREE.Vector3();
  if (at) centre.copy(at);
  else {
    const h = THREE.MathUtils.clamp(point.clone().sub(hips).dot(up), spine.sub(hips).dot(up) - 0.03, chest.sub(hips).dot(up));
    centre.copy(hips).addScaledVector(up, h);
  }
  centre.addScaledVector(n, -centre.clone().sub(point).dot(n));
  return { point: point.clone(), n, centre, up, out };
}

/** One arm on one top as it was cut: which of the top's vertices move with it and how much, and where its bones were. */
export interface LimbRest {
  /** 0 his left arm, 1 his right. */
  readonly side: 0 | 1;
  /** The top's vertices that move with the arm; for each, its share with the upper arm and with the forearm and hand. */
  readonly idx: Uint32Array;
  readonly wu: Float32Array;
  readonly wf: Float32Array;
  /** Where each was, in the top's frame: position, normal, and its skin turn (`aSkinQuat`) when the body has one. */
  readonly rest: Float32Array;
  readonly restN: Float32Array;
  readonly restQ: Float32Array | null;
  /** The shoulder, the elbow and the end of the hand (world, as cut), and the bones' thicknesses. */
  readonly shoulder: THREE.Vector3;
  readonly elbow: THREE.Vector3;
  readonly wrist: THREE.Vector3;
  readonly ru: number;
  readonly rf: number;
  /** The elbow's hinge (world, as cut) and its bend then about it (the forearm's own turn about its x, radians). */
  readonly elbowAxis: THREE.Vector3;
  readonly elbowAngle: number;
}

/** The parts of a peel, cut and sorted. */
export interface PeelParts {
  readonly base: CutSide;
  /** On the plane's +normal side, and on its other side. */
  readonly a: CutSide;
  readonly b: CutSide;
  readonly limbsA: LimbRest[];
  readonly limbsB: LimbRest[];
  /** Each piece's real insides, in its own frame (`PeelBuild.insides`); null with none. */
  readonly baseInt: THREE.BufferGeometry | null;
  /**
   * His whole body's skin weight by bone as it was baked (the base keeps its skinning, so his hips and legs go over as a
   * ragdoll with the peel hinged on his pelvis: `SliceField.cutPeel`); null on a machine, which has none.
   */
  readonly weights: Float32Array | null;
  readonly aInt: THREE.BufferGeometry | null;
  readonly bInt: THREE.BufferGeometry | null;
}

/**
 * Real insides for a peel (the katana slice's posed skeleton and organs, `Character.bakeInteriorPose` + `cutInterior`):
 * the open-cavity options for his pose (`buildCavityOptions` in sliced.ts), and which organs are not drawn inside him
 * because the reveal throws them out (`revealCut`: the stomach, the liver, a lung), so there is one set of organs.
 */
export interface PeelInsides {
  readonly cavity: CavityOptions;
  readonly headCenter?: THREE.Vector3;
  readonly headRadius?: number;
  readonly skipOrgans: number;
}

/** The organs a revealed peel throws out (`revealCut`), as `bakeInteriorPose`'s `skipOrgans` bits. */
export function revealedOrgans(organsGone: number): number {
  const lung = (organsGone & (1 << Organ.lungL)) === 0 ? Organ.lungL : Organ.lungR;
  return (1 << Organ.stomach) | (1 << Organ.liver) | (1 << lung);
}

/** What the slice lends a build: the bones a plane crosses, the rig's weld table, every bone's world matrix. */
export interface PeelDeps {
  crossings(char: CharacterInstance, point: THREE.Vector3, normal: THREE.Vector3): BoneCrossing[];
  weldFor(char: CharacterInstance, geometry: THREE.BufferGeometry): Int32Array;
  /** Whether his skin has moved past the slack since `pose` (`poseMoved`). */
  moved(char: CharacterInstance, pose: Float32Array): boolean;
}

const _p = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** Distance from `p` to the segment `a`..`b`. */
function segDist(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  _b.copy(b).sub(a);
  const len = _b.lengthSq();
  const t = len > 1e-9 ? THREE.MathUtils.clamp(_a.copy(p).sub(a).dot(_b) / len, 0, 1) : 0;
  return _a.copy(a).addScaledVector(_b, t).distanceTo(p);
}

interface Capsule { a: THREE.Vector3; b: THREE.Vector3; r: number }

function capsuleOf(char: CharacterInstance, bone: number): Capsule | null {
  const hit = char.rig.bones[bone]?.hit;
  if (!hit) return null;
  const m = char.bones[bone]!.matrixWorld;
  return { a: new THREE.Vector3(...hit.from).applyMatrix4(m), b: new THREE.Vector3(...hit.to).applyMatrix4(m), r: hit.radius };
}

/**
 * The peel's cut, a stage a step: the bake is made as it is built (his pose then), then the waist, the top's split, the
 * arms. `finished` once all are done or it failed; `parts` then holds what it made, taken by the slice (`take`).
 *
 * With `insides` (the katana slice's real insides) there are two more stages and both cut faces show his real ribs,
 * spine and organs, cut through: the base's waist is cut again as an open cavity (the opened belly, his bowel and pelvis
 * inside it) with his posed insides cut on that plane; the tops keep a closed waist (a plane cannot re-cut an open
 * face), and the kill's plane opens each top's chest and belly as a cavity with his insides cut on it. His arms' bones
 * are left out of the insides: the arms hang loose and bend (`deformLimb`), and an inside that did not bend with them
 * would poke through. Stages: [0] waist, [1] the base's open waist, [2] his insides baked and cut at the waist, [3] the
 * split, [4] the insides cut on the kill's plane and the pieces joined, [5] the arms.
 */
export class PeelBuild {
  stage = 0;
  failed = false;
  born = 0;
  /** Milliseconds each stage took, for checks: the bake, then each stage in turn (`STAGES`). */
  readonly ms: number[] = [0, 0, 0, 0, 0, 0, 0];
  private geometry: THREE.BufferGeometry | null;
  private weld: Int32Array | null;
  private waist: CutResult | null = null;
  /** The base's side of the waist, cut open (`insides`): replaces `waist.below`. */
  private openBelow: CutSide[] | null = null;
  private openBelowInt: (THREE.BufferGeometry | null)[] | null = null;
  /** His insides above the waist (world, whole triangles only), for the kill's plane. */
  private insideTop: THREE.BufferGeometry | null = null;
  private topCut: CutResult | null = null;
  private base: CutSide | null = null;
  private baseInt: THREE.BufferGeometry | null = null;
  /** His skin weight by bone (`PeelParts.weights`). */
  private readonly weights: Float32Array | null;
  private a: CutSide | null = null;
  private b: CutSide | null = null;
  private aInt: THREE.BufferGeometry | null = null;
  private bInt: THREE.BufferGeometry | null = null;
  private leftOnA = false;
  private rightOnA = false;
  private limbsA: LimbRest[] = [];
  private limbsB: LimbRest[] = [];

  /** Every stage after the bake. */
  static readonly STAGES = 6;

  constructor(
    readonly char: CharacterInstance,
    readonly frame: PeelFrame,
    /** The hinge point asked for, if any: a kill asking for another is cut afresh. */
    readonly at: THREE.Vector3 | null,
    readonly reveal: boolean,
    readonly machine: boolean,
    /** Loose arms are weighed (not with the energy blade, nor on a machine). */
    readonly limp: boolean,
    /** Every bone's world matrix as he stood, and which life of a pooled body this is for. */
    readonly pose: Float32Array,
    readonly epoch: number,
    private readonly deps: PeelDeps,
    /** His real insides in the cut faces (not on a machine, nor with the energy blade); null: flat faces as before. */
    readonly insides: PeelInsides | null = null,
  ) {
    const t = performance.now();
    // Skinned, but for a machine: the base's hips and legs become a ragdoll when he is let go, with the tops on its pelvis.
    this.geometry = char.bakePose(false, !machine);
    this.weld = deps.weldFor(char, this.geometry);
    this.weights = machine ? null : boneWeights(this.geometry, char.rig.bones.length);
    this.ms[0] = performance.now() - t;
  }

  get finished(): boolean {
    return this.failed || this.stage >= PeelBuild.STAGES;
  }

  step(): void {
    if (this.finished) return;
    // Each stage reads his bones (the arm's joints, the bones a plane crosses, which side a shoulder is on): they must be
    // the pose he was baked in. Moved since (even if he is put back by the kill), the build is no good and the kill cuts
    // him afresh.
    if (this.deps.moved(this.char, this.pose)) {
      this.failed = true;
      return;
    }
    const t = performance.now();
    const at = this.stage;
    switch (at) {
      case 0: this.cutWaist(); break;
      case 1: this.openWaist(); break;
      case 2: this.insidesAtWaist(); break;
      case 3: this.splitTop(); break;
      case 4: this.joinTops(); break;
      default: this.weighArms();
    }
    this.ms[at + 1] = performance.now() - t;
    this.stage++;
    // Without insides there is nothing to do at the open waist or the insides, and the join is a moment's work: the
    // build is three frames, as it was (waist, split and join, arms).
    if (!this.insides && !this.failed) {
      if (this.stage === 1) this.stage = 3;
      else if (this.stage === 4) {
        const j = performance.now();
        this.joinTops();
        this.ms[5] = performance.now() - j;
        this.stage = 5;
      }
    }
  }

  /**
   * The bones a plane crosses, as bone discs on its cut. With real insides, only those of his limbs (his insides draw his
   * trunk's own bones, cut).
   */
  private crossingsOf(point: THREE.Vector3, normal: THREE.Vector3): BoneCrossing[] {
    if (this.machine) return [];
    const all = this.deps.crossings(this.char, point, normal);
    if (!this.insides) return all;
    return all.filter(c => LIMB_REGIONS.has(regionNear(this.char, _p.set(c.x, c.y, c.z))));
  }

  /** His waist across, through the hinge: the base comes off. Closed, so the kill's plane can cut the top again. */
  private cutWaist(): void {
    const { centre, up } = this.frame;
    const geometry = this.geometry!;
    // His limbs' bones only (a forearm hanging past his waist): the waist is not cut through his spine.
    const crossings = this.machine ? [] : this.deps.crossings(this.char, centre, up).filter(c => LIMB_REGIONS.has(regionNear(this.char, _p.set(c.x, c.y, c.z))));
    this.waist = cutMesh(geometry, centre, up, crossings, this.weld, 32, undefined, !this.machine);
    if (!this.insides) {
      geometry.dispose();
      this.geometry = null;
    }
    if (this.waist.above.length === 0 || this.waist.below.length === 0) this.failed = true;
  }

  /** With insides: the same waist again, its trunk left open (the base's opened belly); only its lower side is kept. */
  private openWaist(): void {
    if (!this.insides) return;
    const { centre, up } = this.frame;
    const geometry = this.geometry!;
    // Open in front of his spine only: the gut tear opens his belly; his back and spine stay whole (closed with meat).
    const open = cutMesh(geometry, centre, up, this.crossingsOf(centre, up), this.weld, 32, { ...this.insides.cavity, closeBehind: this.behind() }, !this.machine);
    geometry.dispose();
    this.geometry = null;
    for (const sd of open.above) sd.geometry.dispose();
    // The same plane through the same body: the same pieces, so the flat cut's sorting holds for these. If not, flat.
    if (open.below.length !== this.waist!.below.length) {
      for (const sd of open.below) sd.geometry.dispose();
      return;
    }
    this.openBelow = open.below;
  }

  /**
   * Where the gut tear stops on the waist (`CavityOptions.closeBehind`): a line across his waist just in front of his spine
   * (his spine lies a quarter of the way in from his back, `spineZ` in anatomy/build.ts, behind his bones' line), facing
   * forward. In the world.
   */
  private behind(): { point: THREE.Vector3; normal: THREE.Vector3 } {
    const { centre, up } = this.frame;
    const m = (this.char.bones[HumanoidBone.hips] ?? this.char.root).matrixWorld.elements;
    const fwd = new THREE.Vector3(m[8]!, m[9]!, m[10]!);
    fwd.addScaledVector(up, -fwd.dot(up));
    if (fwd.lengthSq() < 1e-8) fwd.set(0, 0, 1);
    fwd.normalize();
    const scale = this.char.rig.height / 1.85;
    return { point: centre.clone().addScaledVector(fwd, PeelTuning.spineLine * scale), normal: fwd };
  }

  /** With insides: his posed insides baked (arms left out), cut at the waist for the base, the rest kept for the tops. */
  private insidesAtWaist(): void {
    const ins = this.insides;
    if (!ins || !this.char.bakeInteriorPose) return;
    const { centre, up, n } = this.frame;
    const raw = this.char.bakeInteriorPose({ skipOrgans: this.reveal ? ins.skipOrgans : 0, planePoint: centre, planeNormal: n, keepSkinning: true });
    if (!raw) return;
    const inside = withoutBones(raw, ARM_BONE_SET, null);
    raw.dispose();
    if (!inside) return;
    if (this.openBelow) {
      // Behind the tear's line his insides stop short of the waist (his spine, the back of his pelvis): nothing of them is
      // cut there, under the meat that closes it.
      const b = this.behind();
      const scale = this.char.rig.height / 1.85;
      const base = withoutBehind(inside, centre, up, b.point, b.normal, PeelTuning.spineGap * scale);
      if (base) {
        const cut = cutInterior(base, centre, up, { above: [], below: this.openBelow, loops: 0 }, { headCenter: ins.headCenter, headRadius: ins.headRadius });
        this.openBelowInt = cut.below;
        base.dispose();
      }
    }
    // Whole triangles above the waist only: none pokes out of a top's closed waist face.
    this.insideTop = withoutBones(inside, null, { point: centre, normal: up });
    inside.dispose();
  }

  /**
   * A forearm or hand hanging below the waist goes back with the top, a leg (and the gear on it) stays with the base. Then
   * the kill's plane through the top alone, with the bones it crosses above his waist and, revealed, his ribs (as discs,
   * when he has no real insides); it runs on past him, so an arm held out in front is cut by it too, and an arm's pieces
   * go whole with the top that has its shoulder.
   */
  private splitTop(): void {
    const { char } = this;
    const { centre, up, n } = this.frame;
    const waist = this.waist!;
    this.waist = null;
    const below = this.openBelow ?? waist.below;
    if (this.openBelow) for (const sd of waist.below) sd.geometry.dispose();
    this.openBelow = null;
    const topParts: CutSide[] = [];
    const baseParts: CutSide[] = [];
    const baseInts: (THREE.BufferGeometry | null)[] = [];
    for (const [list, above] of [[waist.above, true], [below, false]] as const) {
      list.forEach((sd, i) => {
        const where = i === 0 ? (above ? 'top' : 'base') : peelSideOf(regionNear(char, _p.copy(sd.origin)), above);
        (where === 'top' ? topParts : baseParts).push(sd);
        const int = above ? null : this.openBelowInt?.[i] ?? null;
        if (where === 'base') baseInts.push(int);
        else int?.dispose();
      });
    }
    this.openBelowInt = null;
    this.baseInt = mergeInteriors(baseParts, baseInts);
    const top = mergeSides(topParts);
    this.base = mergeSides(baseParts);
    const ins = this.insides;
    const crossing: BoneCrossing[] = this.crossingsOf(centre, n).filter(c => (c.x - centre.x) * up.x + (c.y - centre.y) * up.y + (c.z - centre.z) * up.z > 0.005);
    if (this.reveal && !this.machine && !this.insideTop) ribCrossings(char, centre, n, crossing);
    const o = top.origin;
    const local = crossing.map(c => ({ x: c.x - o.x, y: c.y - o.y, z: c.z - o.z, radius: c.radius }));
    // Cut in the top's own frame: the cavity's tests are in the world, so they are moved with it.
    const cavity: CavityOptions | undefined = this.insideTop && ins ? {
      ...ins.cavity,
      headCenter: ins.cavity.headCenter?.clone().sub(o),
      shouldOpen: ins.cavity.shouldOpen ? (area, c) => ins.cavity.shouldOpen!(area, _c.copy(c).add(o)) : undefined,
      frameOffset: o,
      interiorGeo: this.insideTop,
      interiorGeoLocal: false,
    } : undefined;
    const split = cutMesh(top.geometry, _p.copy(centre).sub(o), n, local, weldTable(top.geometry), 32, cavity);
    top.geometry.dispose();
    if (split.above.length === 0 || split.below.length === 0 || split.loops === 0) {
      for (const sd of [...split.above, ...split.below]) sd.geometry.dispose();
      this.failed = true;
      return;
    }
    for (const sd of [...split.above, ...split.below]) sd.origin.add(o);
    this.topCut = split;
  }

  /** His insides cut on the kill's plane, given to the pieces; the pieces joined into the two tops, the lip turned out. */
  private joinTops(): void {
    const split = this.topCut!;
    this.topCut = null;
    const { char } = this;
    const { centre, n } = this.frame;
    let intAbove: (THREE.BufferGeometry | null)[] = split.above.map(() => null);
    let intBelow: (THREE.BufferGeometry | null)[] = split.below.map(() => null);
    if (this.insideTop && this.insides) {
      // World positions and world plane, against the pieces' world origins: each comes out in its piece's own frame.
      const cut = cutInterior(this.insideTop, centre, n, split, { headCenter: this.insides.headCenter, headRadius: this.insides.headRadius });
      intAbove = cut.above;
      intBelow = cut.below;
      this.insideTop.dispose();
      this.insideTop = null;
    }
    const onA = (bone: number): boolean => _p.setFromMatrixPosition(char.bones[bone]!.matrixWorld).sub(centre).dot(n) > 0;
    this.leftOnA = onA(HumanoidBone.upperArmL);
    this.rightOnA = onA(HumanoidBone.upperArmR);
    const partsA: CutSide[] = [split.above[0]!];
    const partsB: CutSide[] = [split.below[0]!];
    const intsA: (THREE.BufferGeometry | null)[] = [intAbove[0] ?? null];
    const intsB: (THREE.BufferGeometry | null)[] = [intBelow[0] ?? null];
    for (const [list, ints, above] of [[split.above, intAbove, true], [split.below, intBelow, false]] as const) {
      list.forEach((sd, i) => {
        if (i === 0) return;
        const region = regionNear(char, sd.origin);
        const side = ARM_L.has(region) ? this.leftOnA : ARM_R.has(region) ? this.rightOnA : above;
        (side ? partsA : partsB).push(sd);
        (side ? intsA : intsB).push(ints[i] ?? null);
      });
    }
    this.aInt = mergeInteriors(partsA, intsA);
    this.bInt = mergeInteriors(partsB, intsB);
    this.a = mergeSides(partsA);
    this.b = mergeSides(partsB);
    // His insides show through each top's opened face: its skin is lined as a cavity's wall, outline or none.
    if (this.aInt) lineCavity(this.a);
    if (this.bInt) lineCavity(this.b);
    // Torn open: the skin's lip along both edges turned out (the energy blade's too: its burn starts at the cut face).
    // The outer shell only: his insides are not turned out with it.
    if (this.reveal && !this.machine) {
      flareCut(this.a);
      flareCut(this.b);
    }
  }

  /** Each top's arm, weighed vertex by vertex against his trunk by the nearest bones' hit capsules. */
  private weighArms(): void {
    if (!this.limp || this.machine || this.char.rig.bones[HumanoidBone.upperArmL]?.name !== 'upperArmL') return;
    for (const side of [0, 1] as const) {
      const onA = side === 0 ? this.leftOnA : this.rightOnA;
      const limb = weighLimb(this.char, onA ? this.a! : this.b!, side);
      if (limb) (onA ? this.limbsA : this.limbsB).push(limb);
    }
  }

  /** What it made, once finished and not failed; the build lets go of it. */
  take(): PeelParts | null {
    if (this.failed || !this.finished || !this.base || !this.a || !this.b) return null;
    const parts = {
      base: this.base, a: this.a, b: this.b, limbsA: this.limbsA, limbsB: this.limbsB,
      baseInt: this.baseInt, aInt: this.aInt, bInt: this.bInt, weights: this.weights,
    };
    this.base = this.a = this.b = null;
    this.baseInt = this.aInt = this.bInt = null;
    return parts;
  }

  dispose(): void {
    this.geometry?.dispose();
    this.geometry = null;
    if (this.waist) for (const sd of [...this.waist.above, ...this.waist.below]) sd.geometry.dispose();
    this.waist = null;
    if (this.openBelow) for (const sd of this.openBelow) sd.geometry.dispose();
    this.openBelow = null;
    if (this.openBelowInt) for (const g of this.openBelowInt) g?.dispose();
    this.openBelowInt = null;
    this.insideTop?.dispose();
    this.insideTop = null;
    if (this.topCut) for (const sd of [...this.topCut.above, ...this.topCut.below]) sd.geometry.dispose();
    this.topCut = null;
    this.base?.geometry.dispose();
    this.a?.geometry.dispose();
    this.b?.geometry.dispose();
    this.base = this.a = this.b = null;
    this.baseInt?.dispose();
    this.aInt?.dispose();
    this.bInt?.dispose();
    this.baseInt = this.aInt = this.bInt = null;
  }
}

/** Regions whose bones a peel with real insides still shows as bone discs on its cut: his limbs. */
const LIMB_REGIONS: ReadonlySet<string> = new Set(['armL', 'forearmL', 'handL', 'armR', 'forearmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']);
/** His arms' bones: left out of a peel's insides (the arms hang loose and bend). */
const ARM_BONE_SET: ReadonlySet<number> = new Set([...ARM_BONES[0], ...ARM_BONES[1]]);
const _c = new THREE.Vector3();

/**
 * A baked insides geometry (world, `aPart`, optionally skinned) without the triangles that mostly ride `bones` (by skin
 * weight, half or more), and with `keepAbove` only whole triangles on the plane's + side. Skin attributes dropped. Null
 * when nothing is left.
 */
export function withoutBones(
  g: THREE.BufferGeometry, bones: ReadonlySet<number> | null, keepAbove: { point: THREE.Vector3; normal: THREE.Vector3 } | null,
): THREE.BufferGeometry | null {
  const pos = g.getAttribute('position').array as Float32Array;
  const si = g.getAttribute('skinIndex')?.array as ArrayLike<number> | undefined;
  const sw = g.getAttribute('skinWeight')?.array as ArrayLike<number> | undefined;
  const idx = g.getIndex()!.array as ArrayLike<number>;
  const count = g.getAttribute('position').count;
  const drop = new Uint8Array(count);
  if (bones && si && sw) {
    for (let i = 0; i < count; i++) {
      let w = 0, total = 0;
      for (let j = 0; j < 4; j++) {
        const x = sw[i * 4 + j]!;
        total += x;
        if (bones.has(si[i * 4 + j]!)) w += x;
      }
      if (total > 0 && w * 2 >= total) drop[i] = 1;
    }
  }
  if (keepAbove) {
    const { point: p, normal: m } = keepAbove;
    const off = m.x * p.x + m.y * p.y + m.z * p.z;
    for (let i = 0; i < count; i++) if (pos[i * 3]! * m.x + pos[i * 3 + 1]! * m.y + pos[i * 3 + 2]! * m.z - off <= 0) drop[i] = 1;
  }
  const keep: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    if (drop[a] || drop[b] || drop[c]) continue;
    keep.push(a, b, c);
  }
  if (keep.length === 0) return null;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    if (name === 'skinIndex' || name === 'skinWeight') continue;
    out.setAttribute(name, g.getAttribute(name));
  }
  out.setIndex(count <= 65535 ? new THREE.BufferAttribute(Uint16Array.from(keep), 1) : new THREE.BufferAttribute(Uint32Array.from(keep), 1));
  // The attributes are shared with `g` until it is disposed: copy them, so either can go first.
  for (const name of Object.keys(out.attributes)) out.setAttribute(name, out.getAttribute(name).clone());
  return out;
}

/**
 * A baked insides geometry without its triangles that reach behind the line through `line` (in the waist's plane, facing
 * `forward`) within `gap` below the waist (`point`, `up`) or above it: what is behind the gut tear (his spine, the back of
 * his pelvis) stops `gap` short of the waist. Null when nothing is left.
 */
export function withoutBehind(
  g: THREE.BufferGeometry, point: THREE.Vector3, up: THREE.Vector3, line: THREE.Vector3, forward: THREE.Vector3, gap: number,
): THREE.BufferGeometry | null {
  const pos = g.getAttribute('position').array as Float32Array;
  const idx = g.getIndex()!.array as ArrayLike<number>;
  const count = g.getAttribute('position').count;
  const upOff = up.x * point.x + up.y * point.y + up.z * point.z;
  const fwdOff = forward.x * line.x + forward.y * line.y + forward.z * line.z;
  const drop = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const x = pos[i * 3]!, y = pos[i * 3 + 1]!, z = pos[i * 3 + 2]!;
    const h = x * up.x + y * up.y + z * up.z - upOff;
    const f = x * forward.x + y * forward.y + z * forward.z - fwdOff;
    if (f < 0 && h > -gap) drop[i] = 1;
  }
  const keep: number[] = [];
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t]!, b = idx[t + 1]!, c = idx[t + 2]!;
    if (drop[a] || drop[b] || drop[c]) continue;
    keep.push(a, b, c);
  }
  if (keep.length === 0) return null;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) out.setAttribute(name, g.getAttribute(name).clone());
  out.setIndex(count <= 65535 ? new THREE.BufferAttribute(Uint16Array.from(keep), 1) : new THREE.BufferAttribute(Uint32Array.from(keep), 1));
  return out;
}

/**
 * The insides of pieces about to be joined (`mergeSides`, which keeps the first piece's origin), as one geometry in that
 * frame: each moved by its piece's origin, the skull's three groups kept (the bone's own, its front, its BackSide lining).
 * The geometries given are disposed. Null when none has any.
 */
export function mergeInteriors(parts: readonly CutSide[], ints: readonly (THREE.BufferGeometry | null)[]): THREE.BufferGeometry | null {
  const live: { g: THREE.BufferGeometry; dx: number; dy: number; dz: number }[] = [];
  const o = parts[0]!.origin;
  ints.forEach((g, i) => {
    if (!g) return;
    const s = parts[i]!.origin;
    live.push({ g, dx: s.x - o.x, dy: s.y - o.y, dz: s.z - o.z });
  });
  if (live.length === 0) return null;
  if (live.length === 1 && live[0]!.dx === 0 && live[0]!.dy === 0 && live[0]!.dz === 0) return live[0]!.g;
  const names = ['position', 'normal', 'color', 'uv'].filter(nm => live.every(l => l.g.getAttribute(nm)));
  let verts = 0;
  for (const l of live) verts += l.g.getAttribute('position').count;
  const out = new THREE.BufferGeometry();
  for (const name of names) {
    const size = live[0]!.g.getAttribute(name).itemSize;
    const arr = new Float32Array(verts * size);
    let at = 0;
    for (const l of live) {
      const src = l.g.getAttribute(name).array as Float32Array;
      const n = l.g.getAttribute('position').count * size;
      if (name === 'position') {
        for (let i = 0; i < n; i += 3) {
          arr[at + i] = src[i]! + l.dx;
          arr[at + i + 1] = src[i + 1]! + l.dy;
          arr[at + i + 2] = src[i + 2]! + l.dz;
        }
      } else arr.set(src.subarray(0, n), at);
      at += n;
    }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  // The skull's triangles (groups 1 and 2, one range) go after the rest, as `cutInterior` lays them out.
  const plain: number[] = [];
  const skull: number[] = [];
  let base = 0;
  for (const l of live) {
    const idx = l.g.getIndex()!.array as ArrayLike<number>;
    const total = l.g.getIndex()!.count;
    const sg = l.g.userData.hasSkullLining ? l.g.groups.find(gr => gr.materialIndex === 1) : undefined;
    const from = sg ? sg.start : total;
    for (let i = 0; i < total; i++) (i < from ? plain : skull).push(idx[i]! + base);
    base += l.g.getAttribute('position').count;
    l.g.dispose();
  }
  const index = verts <= 65535 ? new Uint16Array(plain.length + skull.length) : new Uint32Array(plain.length + skull.length);
  index.set(plain, 0);
  index.set(skull, plain.length);
  out.setIndex(new THREE.BufferAttribute(index, 1));
  if (skull.length > 0) {
    if (plain.length > 0) out.addGroup(0, plain.length, 0);
    out.addGroup(plain.length, skull.length, 1);
    out.addGroup(plain.length, skull.length, 2);
    out.userData.hasSkullLining = true;
  }
  return out;
}

/**
 * Which of the piece's vertices move with the arm on `side` (0 left, 1 right) and how much: by the surface distance to his
 * upper arm, to his forearm and hand, and to his trunk (hips, spine, chest, neck, head), shared softly over `BLEND`. A
 * vertex inside the arm (a cut face the arm hid) goes with it too. Null when no vertex does.
 */
export function weighLimb(char: CharacterInstance, piece: CutSide, side: 0 | 1): LimbRest | null {
  const [ub, fb, hb] = ARM_BONES[side];
  const upper = capsuleOf(char, ub);
  const fore = capsuleOf(char, fb);
  const hand = capsuleOf(char, hb);
  if (!upper || !fore) return null;
  const torso = TORSO_BONES.map(b => capsuleOf(char, b)).filter((c): c is Capsule => c !== null);
  const g = piece.geometry;
  const pos = g.getAttribute('position').array as Float32Array;
  const nor = g.getAttribute('normal')?.array as Float32Array | undefined;
  const quat = g.getAttribute('aSkinQuat')?.array as Float32Array | undefined;
  const count = pos.length / 3;
  const keep: number[] = [];
  const wus: number[] = [];
  const wfs: number[] = [];
  const o = piece.origin;
  for (let i = 0; i < count; i++) {
    _p.set(pos[i * 3]! + o.x, pos[i * 3 + 1]! + o.y, pos[i * 3 + 2]! + o.z);
    let dT = Infinity;
    for (const c of torso) dT = Math.min(dT, segDist(_p, c.a, c.b) - c.r);
    const dU = segDist(_p, upper.a, upper.b) - upper.r;
    let dF = segDist(_p, fore.a, fore.b) - fore.r;
    if (hand) dF = Math.min(dF, segDist(_p, hand.a, hand.b) - hand.r);
    const m = Math.min(dT, dU, dF);
    const eT = Math.exp(-(dT - m) / BLEND);
    const eU = Math.exp(-(dU - m) / BLEND);
    const eF = Math.exp(-(dF - m) / BLEND);
    const sum = eT + eU + eF;
    const wu = eU / sum;
    const wf = eF / sum;
    if (wu + wf < MIN_WEIGHT) continue;
    keep.push(i);
    wus.push(wu);
    wfs.push(wf);
  }
  if (keep.length === 0) return null;
  const n = keep.length;
  const idx = Uint32Array.from(keep);
  const rest = new Float32Array(n * 3);
  const restN = new Float32Array(n * 3);
  const restQ = quat ? new Float32Array(n * 4) : null;
  for (let k = 0; k < n; k++) {
    const i = idx[k]!;
    rest[k * 3] = pos[i * 3]!; rest[k * 3 + 1] = pos[i * 3 + 1]!; rest[k * 3 + 2] = pos[i * 3 + 2]!;
    if (nor) {
      restN[k * 3] = nor[i * 3]!; restN[k * 3 + 1] = nor[i * 3 + 1]!; restN[k * 3 + 2] = nor[i * 3 + 2]!;
    }
    if (restQ && quat) for (let c = 0; c < 4; c++) restQ[k * 4 + c] = quat[i * 4 + c]!;
  }
  const at = (b: number) => new THREE.Vector3().setFromMatrixPosition(char.bones[b]!.matrixWorld);
  const wrist = hand ? hand.b.clone() : fore.b.clone();
  const fm = char.bones[fb]!;
  const elbowAxis = new THREE.Vector3().setFromMatrixColumn(fm.matrixWorld, 0).normalize();
  // The forearm's own turn about its hinge, as it stands: bent is negative (the rig's walk bends it so).
  _q.copy(fm.quaternion);
  let elbowAngle = 2 * Math.atan2(_q.x, _q.w);
  if (elbowAngle > Math.PI) elbowAngle -= Math.PI * 2;
  else if (elbowAngle < -Math.PI) elbowAngle += Math.PI * 2;
  return {
    side, idx, wu: Float32Array.from(wus), wf: Float32Array.from(wfs), rest, restN, restQ,
    shoulder: at(ub), elbow: at(fb), wrist, ru: upper.r, rf: fore.r, elbowAxis, elbowAngle,
  };
}

/** A body's pose: where it is, how it is turned. */
export interface BodyPose { readonly t: { x: number; y: number; z: number }; readonly q: { x: number; y: number; z: number; w: number } }

const _qt = new THREE.Quaternion();
const _qu = new THREE.Quaternion();
const _qf = new THREE.Quaternion();
const _mu = new THREE.Matrix3();
const _mf = new THREE.Matrix3();
const _tu = new THREE.Vector3();
const _tf = new THREE.Vector3();
const _m4 = new THREE.Matrix4();
const _w = new THREE.Vector3();

/**
 * Where a bone body takes a point of the top, in the top's own frame now: the point as cut (top frame, top origin `o`), put
 * on the body as it was made (unturned, at `c`), carried by the body to where it is, and seen from the top where it is.
 * `R p + T`: `R` into `m`, `T` into `t`, the turn into `q`.
 */
function carry(top: BodyPose, body: BodyPose, o: THREE.Vector3, c: THREE.Vector3, m: THREE.Matrix3, t: THREE.Vector3, q: THREE.Quaternion): void {
  _qt.set(top.q.x, top.q.y, top.q.z, top.q.w).invert();
  q.set(body.q.x, body.q.y, body.q.z, body.q.w);
  _w.copy(o).sub(c).applyQuaternion(q);
  t.set(_w.x + body.t.x - top.t.x, _w.y + body.t.y - top.t.y, _w.z + body.t.z - top.t.z).applyQuaternion(_qt);
  q.premultiply(_qt);
  m.setFromMatrix4(_m4.makeRotationFromQuaternion(q));
}

/**
 * The arm's vertices placed by its two bodies (`upper` made at `cu`, `fore` at `cf`), each its share, the rest of each
 * vertex staying with the top: positions, normals and skin turns written into the top's own arrays. No allocation.
 */
export function deformLimb(
  limb: LimbRest, top: BodyPose, o: THREE.Vector3, upper: BodyPose, cu: THREE.Vector3, fore: BodyPose, cf: THREE.Vector3,
  pos: Float32Array, nor: Float32Array | null, quat: Float32Array | null,
): void {
  carry(top, upper, o, cu, _mu, _tu, _qu);
  carry(top, fore, o, cf, _mf, _tf, _qf);
  const u = _mu.elements;
  const f = _mf.elements;
  const n = limb.idx.length;
  for (let k = 0; k < n; k++) {
    const i = limb.idx[k]!;
    const wu = limb.wu[k]!;
    const wf = limb.wf[k]!;
    const wt = 1 - wu - wf;
    const x = limb.rest[k * 3]!, y = limb.rest[k * 3 + 1]!, z = limb.rest[k * 3 + 2]!;
    // Column-major: x' = e0 x + e3 y + e6 z.
    pos[i * 3] = wt * x + wu * (u[0]! * x + u[3]! * y + u[6]! * z + _tu.x) + wf * (f[0]! * x + f[3]! * y + f[6]! * z + _tf.x);
    pos[i * 3 + 1] = wt * y + wu * (u[1]! * x + u[4]! * y + u[7]! * z + _tu.y) + wf * (f[1]! * x + f[4]! * y + f[7]! * z + _tf.y);
    pos[i * 3 + 2] = wt * z + wu * (u[2]! * x + u[5]! * y + u[8]! * z + _tu.z) + wf * (f[2]! * x + f[5]! * y + f[8]! * z + _tf.z);
    if (nor) {
      const a = limb.restN[k * 3]!, b = limb.restN[k * 3 + 1]!, c = limb.restN[k * 3 + 2]!;
      let nx = wt * a + wu * (u[0]! * a + u[3]! * b + u[6]! * c) + wf * (f[0]! * a + f[3]! * b + f[6]! * c);
      let ny = wt * b + wu * (u[1]! * a + u[4]! * b + u[7]! * c) + wf * (f[1]! * a + f[4]! * b + f[7]! * c);
      let nz = wt * c + wu * (u[2]! * a + u[5]! * b + u[8]! * c) + wf * (f[2]! * a + f[5]! * b + f[8]! * c);
      const l = 1 / (Math.hypot(nx, ny, nz) || 1);
      nx *= l; ny *= l; nz *= l;
      nor[i * 3] = nx; nor[i * 3 + 1] = ny; nor[i * 3 + 2] = nz;
    }
    if (quat && limb.restQ) {
      // The skin's turn goes with the bone that has most of it (the normal map only needs the right half of the sphere).
      const r = wu + wf < 0.5 ? null : wf > wu ? _qf : _qu;
      const qx = limb.restQ[k * 4]!, qy = limb.restQ[k * 4 + 1]!, qz = limb.restQ[k * 4 + 2]!, qw = limb.restQ[k * 4 + 3]!;
      if (!r) {
        quat[i * 4] = qx; quat[i * 4 + 1] = qy; quat[i * 4 + 2] = qz; quat[i * 4 + 3] = qw;
      } else {
        quat[i * 4] = r.w * qx + r.x * qw + r.y * qz - r.z * qy;
        quat[i * 4 + 1] = r.w * qy - r.x * qz + r.y * qw + r.z * qx;
        quat[i * 4 + 2] = r.w * qz + r.x * qy - r.y * qx + r.z * qw;
        quat[i * 4 + 3] = r.w * qw - r.x * qx - r.y * qy - r.z * qz;
      }
    }
  }
}

/** Total skin weight by bone over a skinned geometry (0 for every bone without skinning). */
function boneWeights(g: THREE.BufferGeometry, bones: number): Float32Array {
  const out = new Float32Array(bones);
  const si = g.getAttribute('skinIndex')?.array as Uint8Array | undefined;
  const sw = g.getAttribute('skinWeight')?.array as Uint8Array | undefined;
  if (!si || !sw) return out;
  for (let i = 0; i < si.length; i++) {
    const w = sw[i]!;
    const b = si[i]!;
    if (w > 0 && b < bones) out[b]! += w / 255;
  }
  return out;
}
