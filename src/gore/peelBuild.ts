/**
 * The banana peel's cut, worked out a stage at a time (`SliceField.precut` with `sliceOpts.hinge`; a kill with no precut
 * runs every stage at once): his body baked as he stands, cut across his waist, the kill's plane through the top alone,
 * the pieces sorted and joined, the lip turned out, and the arm on each top weighed so it can hang loose. And the arms'
 * own sum, done each frame without allocating: each arm vertex placed by the two bodies of its arm (`deformLimb`).
 */
import * as THREE from 'three';
import type { CharacterInstance } from '../core/contracts';
import { HumanoidBone } from '../characters/rig';
import { cutMesh, weldTable, type BoneCrossing, type CutResult, type CutSide } from './cut';
import { flareCut, mergeSides, peelSideOf, regionNear, ribCrossings } from './peel';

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
 */
export class PeelBuild {
  stage = 0;
  failed = false;
  born = 0;
  /** Milliseconds each stage took, for checks: the bake, the waist, the split, the arms. */
  readonly ms: number[] = [0, 0, 0, 0];
  private geometry: THREE.BufferGeometry | null;
  private weld: Int32Array | null;
  private waist: CutResult | null = null;
  private base: CutSide | null = null;
  private a: CutSide | null = null;
  private b: CutSide | null = null;
  private leftOnA = false;
  private rightOnA = false;
  private limbsA: LimbRest[] = [];
  private limbsB: LimbRest[] = [];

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
  ) {
    const t = performance.now();
    this.geometry = char.bakePose();
    this.weld = deps.weldFor(char, this.geometry);
    this.ms[0] = performance.now() - t;
  }

  get finished(): boolean {
    return this.failed || this.stage >= 3;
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
    if (this.stage === 0) this.cutWaist();
    else if (this.stage === 1) this.splitTop();
    else this.weighArms();
    this.ms[this.stage + 1] = performance.now() - t;
    this.stage++;
  }

  /** His waist across, through the hinge: the base comes off. */
  private cutWaist(): void {
    const { centre, up } = this.frame;
    const geometry = this.geometry!;
    this.waist = cutMesh(geometry, centre, up, this.machine ? [] : this.deps.crossings(this.char, centre, up), this.weld, 32);
    geometry.dispose();
    this.geometry = null;
    if (this.waist.above.length === 0 || this.waist.below.length === 0) this.failed = true;
  }

  /**
   * A forearm or hand hanging below the waist goes back with the top, a leg (and the gear on it) stays with the base. Then
   * the kill's plane through the top alone, with the bones it crosses above his waist and, revealed, his ribs; it runs on
   * past him, so an arm held out in front is cut by it too, and an arm's pieces go whole with the top that has its shoulder.
   */
  private splitTop(): void {
    const { char } = this;
    const { centre, up, n } = this.frame;
    const waist = this.waist!;
    this.waist = null;
    const topParts: CutSide[] = [];
    const baseParts: CutSide[] = [];
    for (const [list, above] of [[waist.above, true], [waist.below, false]] as const) {
      list.forEach((sd, i) => {
        const where = i === 0 ? (above ? 'top' : 'base') : peelSideOf(regionNear(char, _p.copy(sd.origin)), above);
        (where === 'top' ? topParts : baseParts).push(sd);
      });
    }
    const top = mergeSides(topParts);
    this.base = mergeSides(baseParts);
    const crossing: BoneCrossing[] = this.machine ? [] : this.deps.crossings(char, centre, n).filter(c => (c.x - centre.x) * up.x + (c.y - centre.y) * up.y + (c.z - centre.z) * up.z > 0.005);
    if (this.reveal && !this.machine) ribCrossings(char, centre, n, crossing);
    const local = crossing.map(c => ({ x: c.x - top.origin.x, y: c.y - top.origin.y, z: c.z - top.origin.z, radius: c.radius }));
    const split = cutMesh(top.geometry, _p.copy(centre).sub(top.origin), n, local, weldTable(top.geometry), 32);
    top.geometry.dispose();
    if (split.above.length === 0 || split.below.length === 0 || split.loops === 0) {
      for (const sd of [...split.above, ...split.below]) sd.geometry.dispose();
      this.failed = true;
      return;
    }
    for (const sd of [...split.above, ...split.below]) sd.origin.add(top.origin);
    const onA = (bone: number): boolean => _p.setFromMatrixPosition(char.bones[bone]!.matrixWorld).sub(centre).dot(n) > 0;
    this.leftOnA = onA(HumanoidBone.upperArmL);
    this.rightOnA = onA(HumanoidBone.upperArmR);
    const partsA: CutSide[] = [split.above[0]!];
    const partsB: CutSide[] = [split.below[0]!];
    for (const [list, above] of [[split.above, true], [split.below, false]] as const) {
      list.forEach((sd, i) => {
        if (i === 0) return;
        const region = regionNear(char, sd.origin);
        const side = ARM_L.has(region) ? this.leftOnA : ARM_R.has(region) ? this.rightOnA : above;
        (side ? partsA : partsB).push(sd);
      });
    }
    this.a = mergeSides(partsA);
    this.b = mergeSides(partsB);
    // Torn open: the skin's lip along both edges turned out (the energy blade's too: its burn starts at the cut face).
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
    const parts = { base: this.base, a: this.a, b: this.b, limbsA: this.limbsA, limbsB: this.limbsB };
    this.base = this.a = this.b = null;
    return parts;
  }

  dispose(): void {
    this.geometry?.dispose();
    this.geometry = null;
    if (this.waist) for (const sd of [...this.waist.above, ...this.waist.below]) sd.geometry.dispose();
    this.waist = null;
    this.base?.geometry.dispose();
    this.a?.geometry.dispose();
    this.b?.geometry.dispose();
    this.base = this.a = this.b = null;
  }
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
  const elbowAngle = 2 * Math.atan2(_q.x, _q.w);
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
