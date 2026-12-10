/**
 * The cleave (`katanaBisect`, `DamageInfo.sliceOpts.cleave`, single player only): a man cut down the middle, crown to
 * groin, but held whole where he stands while the scene opens him by hand (the head first, then on down behind the blade as
 * it is pushed), then let go as two halves that peel apart and go down as ragdolls. Two parts:
 *
 * - `CleaveBuild`: the cut worked out a stage a frame from his pose (`SliceField.precut`), so the kill frame only places the
 *   pieces: his skin baked with its weights, cut on the plane, his insides cut with it.
 * - `CleaveHold`: the two halves while they hang. Nothing about them is physics until `part`: their vertices are moved here
 *   (a bend that opens from the cut's low end up to the crown, each cut face turned to the front), and shivered, every frame
 *   the scene asks.
 *
 * The slice (`sliced.ts`) makes the halves and hands them here; nothing else of the slice changes.
 */
import * as THREE from 'three';
import type { CharacterInstance, SlicePlate } from '../core/contracts';
import { cutInterior, cutMesh, type CavityOptions, type CutResult, type CutSide } from './cut';
import type { CutPlane, Half } from './sliced';

export const CleaveTuning = {
  /** Seconds the halves tip apart as rigid pieces after they are let go, before they go over to ragdolls. */
  rigid: 0.46,
  /** Each half's turn outward about its foot as it is let go, rad/s, and its push away across the cut, m/s. */
  spin: 1.25,
  push: 0.12,
  /** Metres over the cut's low end in which the slit opens to its own width. */
  slitRise: 0.1,
  /**
   * A cut worked out ahead is used if no bone has moved more than `poseSlack` since and the kill's plane is within
   * `planeSlack` of the prepared one (which is the one cut): looser than a slice's (2 and 1 cm), because he is held in the
   * pose he was cut in only through the hold, and a big man's shiver is bigger than that.
   */
  poseSlack: 0.045,
  planeSlack: 0.03,
  /** Radians of shiver per metre of `quiver`, and its rate, Hz (the two halves out of step). */
  quiverRate: 17,
};

/** The shape the hanging halves are held in. All world metres; heights are world y. */
export interface CleaveShape {
  /** The cut's low end: nothing under it has opened. */
  depth: number;
  /** Half the width of the slit just over the low end. */
  slit: number;
  /** Half the width of the gap at the crown. */
  top: number;
  /** Radians each half's upper part is turned about its own back, so its cut face comes round to the front. */
  yaw: number;
}

/** The frame the shape is read in: a point on the cut at floor height, its normal (to half 0), his front, the crown's height. */
export interface CleaveFrame {
  readonly origin: THREE.Vector3;
  readonly normal: THREE.Vector3;
  readonly front: THREE.Vector3;
  readonly top: number;
  /** Where the halves turn about when they are let go: his feet, on the floor. */
  readonly foot: THREE.Vector3;
  /** Metres behind the frame's origin, along `front`, of the line each half turns about. */
  readonly back: number;
}

/** A plate's two parts, each in its half's own frame, by the mesh that was split. */
export type PlateSplits = Map<THREE.Mesh, [THREE.BufferGeometry | null, THREE.BufferGeometry | null]>;

export function disposeSplits(splits: PlateSplits): void {
  for (const pair of splits.values()) for (const g of pair) g?.dispose();
  splits.clear();
}

// ---------------------------------------------------------------------------------------------
// The cut, worked out ahead
// ---------------------------------------------------------------------------------------------

export interface CleaveDeps {
  weldFor(char: CharacterInstance, geometry: THREE.BufferGeometry): Int32Array;
  /** His anatomy for the cavities (`buildCavityOptions`); null with his insides off, on a machine or the energy blade. */
  insides(char: CharacterInstance, vaporize: boolean): { cavity: CavityOptions; headCenter?: THREE.Vector3; headRadius?: number } | null;
  boneWeights(geometry: THREE.BufferGeometry, bones: number): Float32Array;
}

export interface CleaveParts {
  /** The half on the plane's normal side, then the other. */
  readonly sides: readonly [CutSide, CutSide];
  readonly interiors: readonly [THREE.BufferGeometry | null, THREE.BufferGeometry | null];
  /** His skin weight by bone as baked (the rag halves read it when they are let go). */
  readonly weights: Float32Array;
  readonly headCenter?: THREE.Vector3;
  readonly headRadius?: number;
}

/** The cut a stage a step: the bake as it is made, then the skin, then his insides. */
export class CleaveBuild {
  born = 0;
  failed = false;
  private stage = 0;
  private geometry: THREE.BufferGeometry | null;
  private readonly weld: Int32Array;
  private readonly info: ReturnType<CleaveDeps['insides']>;
  private weights: Float32Array | null = null;
  private result: CutResult | null = null;
  private interiors: [THREE.BufferGeometry | null, THREE.BufferGeometry | null] = [null, null];
  /** His plates and helmet already split for the two halves, by the mesh on him (`SliceField.warmCleave`). */
  readonly splits: PlateSplits = new Map();

  constructor(
    readonly char: CharacterInstance, readonly plane: CutPlane, readonly vaporize: boolean,
    /** Every bone's world matrix as he stood, and which life of a pooled body this is for. */
    readonly pose: Float32Array, readonly epoch: number, private readonly deps: CleaveDeps,
  ) {
    this.geometry = char.bakePose(false, true);
    this.weld = deps.weldFor(char, this.geometry);
    this.info = deps.insides(char, vaporize);
  }

  get finished(): boolean {
    return this.failed || this.stage >= 2;
  }

  step(): void {
    if (this.finished) return;
    if (this.stage === 0) this.cutSkin();
    else this.cutInsides();
    this.stage++;
  }

  private cutSkin(): void {
    const { point, normal } = this.plane;
    const geometry = this.geometry!;
    this.weights = this.deps.boneWeights(geometry, this.char.rig.bones.length);
    const cavity: CavityOptions = this.info
      ? { ...this.info.cavity, alwaysLining: true }
      : { trunkArea: Infinity, headArea: Infinity, buildLining: true, alwaysLining: true };
    // One piece a side, whatever islands it holds: the halves must stay two.
    const result = cutMesh(geometry, point, normal, [], this.weld, 1, cavity, true);
    geometry.dispose();
    this.geometry = null;
    if (result.above.length !== 1 || result.below.length !== 1) {
      for (const s of [...result.above, ...result.below]) s.geometry.dispose();
      this.failed = true;
      return;
    }
    this.result = result;
  }

  private cutInsides(): void {
    const info = this.info;
    if (!info || !this.char.bakeInteriorPose) return;
    const { point, normal } = this.plane;
    const interior = this.char.bakeInteriorPose({ planePoint: point, planeNormal: normal, keepSkinning: true });
    if (!interior) return;
    const cut = cutInterior(interior, point, normal, this.result!, { headCenter: info.headCenter, headRadius: info.headRadius });
    this.interiors = [cut.above[0] ?? null, cut.below[0] ?? null];
    interior.dispose();
  }

  /** Its halves' skins and insides once cut (still its own): what the renderer warms before the kill. */
  preview(): { sides: CutSide[]; interiors: (THREE.BufferGeometry | null)[] } | null {
    return this.result && !this.failed ? { sides: [this.result.above[0]!, this.result.below[0]!], interiors: this.interiors } : null;
  }

  /** What it made, once finished and not failed; the build lets go of it. */
  take(): CleaveParts | null {
    if (this.failed || !this.finished || !this.result || !this.weights) return null;
    const parts: CleaveParts = {
      sides: [this.result.above[0]!, this.result.below[0]!], interiors: this.interiors, weights: this.weights,
      headCenter: this.info?.headCenter, headRadius: this.info?.headRadius,
    };
    this.result = null;
    this.interiors = [null, null];
    return parts;
  }

  dispose(): void {
    this.geometry?.dispose();
    this.geometry = null;
    if (this.result) for (const s of [...this.result.above, ...this.result.below]) s.geometry.dispose();
    this.result = null;
    for (const g of this.interiors) g?.dispose();
    this.interiors = [null, null];
    disposeSplits(this.splits);
  }
}

// ---------------------------------------------------------------------------------------------
// Plates and helmets, split with him
// ---------------------------------------------------------------------------------------------

/**
 * `geometry` (placed in the world by `matrix`) cut on the plane into the part on the `normal` side and the rest, each in the
 * world less `origins[i]`. Every attribute is carried along the cut edges; a part of a thin shell is given its inner face
 * when `doubled` (the material draws one side only), darker.
 */
export function splitGeometry(
  geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, point: THREE.Vector3, normal: THREE.Vector3,
  origins: readonly [THREE.Vector3, THREE.Vector3], doubled: boolean,
): [THREE.BufferGeometry | null, THREE.BufferGeometry | null] {
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const index = geometry.getIndex();
  const count = index ? index.count : position.count;
  const v = new THREE.Vector3();
  // Each source vertex's side of the plane, worked out once.
  const dist = new Float32Array(position.count);
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i).applyMatrix4(matrix).sub(point);
    dist[i] = v.dot(normal);
  }
  // Each output vertex as a place on a source edge: from `a` toward `b` by `t` (a corner is `a` itself, t 0).
  const made: { a: number[]; b: number[]; t: number[] }[] = [{ a: [], b: [], t: [] }, { a: [], b: [], t: [] }];
  const polyA = [0, 0, 0, 0], polyB = [0, 0, 0, 0], polyT = [0, 0, 0, 0];
  const tri = [0, 0, 0];
  for (let f = 0; f + 2 < count; f += 3) {
    for (let k = 0; k < 3; k++) tri[k] = index ? index.getX(f + k) : f + k;
    for (const side of [0, 1] as const) {
      let n = 0;
      for (let i = 0; i < 3; i++) {
        const a = tri[i]!, b = tri[(i + 1) % 3]!;
        const keepA = side === 0 ? dist[a]! >= 0 : dist[a]! < 0;
        const keepB = side === 0 ? dist[b]! >= 0 : dist[b]! < 0;
        if (keepA) {
          polyA[n] = a; polyB[n] = a; polyT[n] = 0; n++;
        }
        if (keepA !== keepB) {
          polyA[n] = a; polyB[n] = b; polyT[n] = dist[a]! / (dist[a]! - dist[b]!); n++;
        }
      }
      const out = made[side]!;
      for (let i = 1; i + 1 < n; i++) {
        for (const j of [0, i, i + 1]) {
          out.a.push(polyA[j]!); out.b.push(polyB[j]!); out.t.push(polyT[j]!);
        }
      }
    }
  }
  const nm = new THREE.Matrix3().getNormalMatrix(matrix);
  const build = (m: { a: number[]; b: number[]; t: number[] }, origin: THREE.Vector3): THREE.BufferGeometry | null => {
    const verts = m.a.length;
    if (verts === 0) return null;
    const total = verts * (doubled ? 2 : 1);
    const g = new THREE.BufferGeometry();
    for (const name in geometry.attributes) {
      const attr = geometry.getAttribute(name) as THREE.BufferAttribute;
      const size = attr.itemSize;
      // The raw numbers are mixed and copied as they are (a normalized attribute stays normalized).
      const from = attr.array as THREE.TypedArray;
      const Ctor = from.constructor as new (len: number) => THREE.TypedArray;
      const to = new Ctor(total * size);
      // A whole-number attribute takes the nearer end's value; a colour's inner face is darker.
      const nearest = name === 'aMat' || name === 'aPart';
      const dim = name === 'color' || name === 'aColor' ? Math.min(3, size) : 0;
      for (let i = 0; i < total; i++) {
        const inner = i >= verts;
        // The inner face is the same triangles wound the other way.
        let j = inner ? i - verts : i;
        if (inner) j += j % 3 === 1 ? 1 : j % 3 === 2 ? -1 : 0;
        const a = m.a[j]! * size, b = m.b[j]! * size, t = m.t[j]!;
        for (let k = 0; k < size; k++) {
          const x = from[a + k]!;
          let y = t === 0 ? x : nearest ? (t < 0.5 ? x : from[b + k]!) : x + (from[b + k]! - x) * t;
          if (inner && k < dim) y *= 0.4;
          to[i * size + k] = y;
        }
      }
      const out = new THREE.BufferAttribute(to, size, attr.normalized);
      if (name === 'position') {
        for (let i = 0; i < total; i++) {
          v.fromBufferAttribute(out, i).applyMatrix4(matrix).sub(origin);
          out.setXYZ(i, v.x, v.y, v.z);
        }
      } else if (name === 'normal') {
        for (let i = 0; i < total; i++) {
          v.fromBufferAttribute(out, i).applyMatrix3(nm).normalize();
          if (i >= verts) v.negate();
          out.setXYZ(i, v.x, v.y, v.z);
        }
      }
      g.setAttribute(name, out);
    }
    return g;
  };
  return [build(made[0]!, origins[0]), build(made[1]!, origins[1])];
}

// ---------------------------------------------------------------------------------------------
// The halves while they hang
// ---------------------------------------------------------------------------------------------

/** One set of vertices the shape moves: where they were made, and what the bend reads of each. */
interface Bent {
  readonly geometry: THREE.BufferGeometry;
  readonly rest: Float32Array;
  readonly restN: Float32Array | null;
  /** Per vertex: metres across the plane (+ toward half 0), world height, metres along his front. */
  readonly across: Float32Array;
  readonly height: Float32Array;
  readonly along: Float32Array;
}

export interface CleaveHoldDeps {
  scene: THREE.Scene;
  now(): number;
  /** The half made ready to go over to a ragdoll, from his rig as it was cut. */
  rag(half: Half, index: 0 | 1): void;
}

export class CleaveHold {
  /** What the halves hang in until they are let go: the scene makes it the arms' occluder, so the blade is inside him. */
  readonly group = new THREE.Group();
  parted = false;
  private partedAt = 0;
  private handedOn = false;
  private readonly bent: Bent[][] = [[], []];
  private readonly shape: CleaveShape = { depth: 1e3, slit: 0, top: 0, yaw: 0 };
  private readonly home: THREE.Vector3[];

  constructor(readonly halves: readonly [Half, Half], readonly frame: CleaveFrame, private readonly deps: CleaveHoldDeps) {
    this.group.name = 'cleave';
    deps.scene.add(this.group);
    this.home = halves.map(h => h.mesh.position.clone());
    halves.forEach((h, i) => {
      this.group.add(h.mesh);
      this.add(i as 0 | 1, h.side.geometry);
      if (h.interior) this.add(i as 0 | 1, h.interior.geometry);
    });
  }

  /** A geometry in half `index`'s own frame bends with it (a split plate). */
  add(index: 0 | 1, geometry: THREE.BufferGeometry): void {
    const pos = geometry.getAttribute('position') as THREE.BufferAttribute;
    const nor = geometry.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const o = this.halves[index].side.origin;
    const { origin, normal, front } = this.frame;
    const n = pos.count;
    const rest = new Float32Array(n * 3);
    const restN = nor ? new Float32Array(n * 3) : null;
    const across = new Float32Array(n), height = new Float32Array(n), along = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      rest[i * 3] = x;
      rest[i * 3 + 1] = y;
      rest[i * 3 + 2] = z;
      if (restN) {
        restN[i * 3] = nor!.getX(i);
        restN[i * 3 + 1] = nor!.getY(i);
        restN[i * 3 + 2] = nor!.getZ(i);
      }
      const dx = x + o.x - origin.x, dy = y + o.y - origin.y, dz = z + o.z - origin.z;
      across[i] = dx * normal.x + dy * normal.y + dz * normal.z;
      height[i] = y + o.y;
      along[i] = dx * front.x + dy * front.y + dz * front.z;
    }
    // The bend carries it past the sphere it was made with.
    if (geometry.boundingSphere) geometry.boundingSphere.radius += 0.35;
    geometry.boundingBox = null;
    this.bent[index]!.push({ geometry, rest, restN, across, height, along });
  }

  /** The halves in this shape. Cheap when it has not changed. */
  open(s: CleaveShape): void {
    if (this.parted) return;
    const k = this.shape;
    if (Math.abs(s.depth - k.depth) < 1e-4 && Math.abs(s.slit - k.slit) < 1e-5 && Math.abs(s.top - k.top) < 1e-5 && Math.abs(s.yaw - k.yaw) < 1e-4) return;
    k.depth = s.depth;
    k.slit = s.slit;
    k.top = s.top;
    k.yaw = s.yaw;
    const { normal: N, front: F, back } = this.frame;
    const span = Math.max(0.05, this.frame.top - s.depth);
    for (const index of [0, 1] as const) {
      const side = index === 0 ? 1 : -1;
      for (const b of this.bent[index]!) {
        const pos = b.geometry.getAttribute('position') as THREE.BufferAttribute;
        const nor = b.restN ? b.geometry.getAttribute('normal') as THREE.BufferAttribute : null;
        const count = pos.count;
        for (let i = 0; i < count; i++) {
          const over = b.height[i]! - s.depth;
          let x = b.rest[i * 3]!, y = b.rest[i * 3 + 1]!, z = b.rest[i * 3 + 2]!;
          let cos = 1, sin = 0;
          if (over > 0) {
            const rise = Math.min(1, over / CleaveTuning.slitRise);
            const r = Math.min(1, over / span);
            const gap = s.slit * rise * rise * (3 - 2 * rise) + Math.max(0, s.top - s.slit) * r * r;
            const psi = s.yaw * r * Math.sqrt(r);
            cos = Math.cos(psi);
            sin = Math.sin(psi) * side;
            const a = b.across[i]!, d = b.along[i]! + back;
            // Turned about the line up its own back, so the front goes out furthest, then moved off the cut.
            const da = a * cos + d * sin - a + side * gap;
            const df = -a * sin + d * cos - d;
            x += N.x * da + F.x * df;
            y += N.y * da + F.y * df;
            z += N.z * da + F.z * df;
          }
          pos.setXYZ(i, x, y, z);
          if (nor) {
            const nx = b.restN![i * 3]!, ny = b.restN![i * 3 + 1]!, nz = b.restN![i * 3 + 2]!;
            const a = nx * N.x + ny * N.y + nz * N.z;
            const d = nx * F.x + ny * F.y + nz * F.z;
            const da = a * cos + d * sin - a;
            const df = -a * sin + d * cos - d;
            nor.setXYZ(i, nx + N.x * da + F.x * df, ny + N.y * da + F.y * df, nz + N.z * da + F.z * df);
          }
        }
        pos.needsUpdate = true;
        if (nor) nor.needsUpdate = true;
      }
    }
  }

  /**
   * A shiver through both halves at time `t`, `amount` radians about each foot: a man still twitching on his feet. `rock`
   * radians: both thrown back together about their feet, and `dip` metres down (a blow landing on him).
   */
  quiver(t: number, amount: number, rock = 0, dip = 0): void {
    if (this.parted) return;
    // About the level line across him: the turn that takes his crown away from his front.
    _u.set(0, 1, 0).cross(_v.copy(this.frame.front).negate()).normalize();
    _r.setFromAxisAngle(_u, rock);
    this.halves.forEach((h, i) => {
      const side = i === 0 ? 1 : -1;
      const w = t * Math.PI * 2 * CleaveTuning.quiverRate;
      const a = amount * (Math.sin(w + i * 2.1) * 0.7 + Math.sin(w * 0.57 + i) * 0.3) * side;
      _q.setFromAxisAngle(this.frame.front, a).premultiply(_r);
      h.mesh.quaternion.copy(_q);
      h.mesh.position.copy(this.home[i]!).sub(this.frame.foot).applyQuaternion(_q).add(this.frame.foot);
      h.mesh.position.y -= dip;
    });
  }

  /** Lets them go: each tips out about its foot, `scale` of `CleaveTuning.spin`. */
  part(scale = 1): void {
    if (this.parted) return;
    this.parted = true;
    const now = this.deps.now();
    this.partedAt = now;
    this.halves.forEach((h, i) => {
      const side = i === 0 ? 1 : -1;
      h.mesh.position.copy(this.home[i]!);
      h.mesh.quaternion.identity();
      this.deps.scene.add(h.mesh);
      // The rag is made from the shape it has now.
      this.deps.rag(h, i as 0 | 1);
      // About his front, the way that takes the top of this half away from the cut.
      h.spin.copy(this.frame.front).multiplyScalar(-side * CleaveTuning.spin * scale * (side > 0 ? 1 : 0.92));
      if (_v.crossVectors(h.spin, _u.set(0, 1, 0)).dot(this.frame.normal) * side < 0) h.spin.negate();
      if (h.body) h.body.worldCom(_v);
      else _v.copy(this.home[i]!);
      h.slide.crossVectors(h.spin, _v.sub(this.frame.foot)).addScaledVector(this.frame.normal, side * CleaveTuning.push);
      // Keep sibling midline hulls suppressed through the rigid tipping phase until both hand off to ragdolls.
      h.suppressRigidFor = CleaveTuning.rigid + 0.05;
      if (h.sear) h.vapor = now;
      h.releaseAt = Math.max(1e-6, now);
    });
    this.group.removeFromParent();
  }

  /** Each frame after they are let go: their going over to ragdolls is put back until they have tipped apart. */
  tick(): void {
    if (!this.parted || this.handedOn) return;
    let waiting = false;
    for (const h of this.halves) {
      if (h.releaseAt > 0) waiting = true;
      else if (h.ragAt > 0) h.ragAt = this.partedAt + CleaveTuning.rigid;
    }
    this.handedOn = !waiting;
  }

  /** The pieces are gone (a new run): nothing left to hold. */
  dispose(): void {
    this.parted = this.handedOn = true;
    this.group.removeFromParent();
  }
}

const _q = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _u = new THREE.Vector3();

/** The plates a cleave's plane crosses (`burst`) and those it does not: the first are split with him, not burst off him. */
export function cleavedPlates(plates: readonly SlicePlate[]): { split: SlicePlate[]; whole: SlicePlate[] } {
  return { split: plates.filter(p => p.burst), whole: plates.filter(p => !p.burst) };
}
