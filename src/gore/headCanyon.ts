/**
 * The head chop as gore (the `headChop` execution; docs/notes/gore.md "The head canyon"). Owned by `Gore` as
 * `gore.canyon`. Single player only: nothing here is sent, and no slow motion.
 *
 *   `prepare`  ahead of the blow: his head baked as it stands, cut and filled (headCanyonBuild.ts).
 *   `split`    the blow lands: the cut head takes the place of his own, still looking whole, and his helmet comes apart in two.
 *   `carve`    0..1, the hand's way down from the crown to the tongue: the canyon opens behind it and wedges the halves.
 *   `open`     the halves are let go. Each is a soft thing on his jaw (two chains of four joints, front and back), so it
 *              peels, flops and slaps with his head's own movement; blood shoots out and his brain falls out.
 *
 * The halves go on moving with the body they are on, standing, falling and lying, until they have been still a while.
 */
import * as THREE from 'three';
import { foldMesh } from './stumps/separationSurface';
import { CG, type CharacterInstance, type Ctx, type RayHit } from '../core/contracts';
import { HumanoidBone as B } from '../characters/rig';
import { registerFarPropGeometry } from '../characters/Character';
import { clamp, rand } from '../core/math';
import type { BloodField } from './blood';
import type { ChunkField } from './chunks';
import { burnTint } from './fire';
import { canyonSteps, type CanyonGeometry, type FlapGeometry, type HeadMeasure, type HeadSkin } from './headCanyonBuild';
import { epochOf } from './sliced';
import type { SpurtField } from './spurt';
import { stumpMaterial, type StumpPatch } from './stumps/material';
import { fitFor } from './stumps';
import { Soup, tissue, tube } from './stumps/kit';
import type { SurfaceBloodField } from './surfaceBlood';

export const CanyonTuning = {
  /** Split heads that go on moving at once; a fourth freezes the oldest where it is. */
  max: 3,
  /** A head with this much weight on a vertex of a triangle takes the triangle with it. */
  headWeight: 0.2,
  sim: {
    substeps: 4,
    /** Metres of pendulum a joint swings as: smaller falls faster. */
    lever: 0.7,
    /** Each joint's pull back toward its rest bend (1/s^2), root first, and that bend (radians). The root is the jaw's. */
    stiffness: [360, 220, 170, 130],
    bend: [0.4, 0.3, 0.32, 0.34],
    /** Little: a half slaps out past where it will lie, swings back and flops again before it is still. */
    damping: 2.4,
    rubbing: 1.9,
    /** Front and back of a half pull each other this hard: low, so it twists and ripples. */
    couple: 10,
    /** The front chain is this much softer than the back, so the two swing out of step. */
    front: 0.78,
    /** The jaw joint's range, each further joint's bend range, and the most any part may turn from upright. */
    root: [-0.02, 0.62] as const,
    joint: [-0.35, 0.75] as const,
    most: 2.4,
    bounce: 0.35,
    /** How much of the head's own acceleration throws the halves about. */
    inertia: 1.5,
    maxAccel: 28,
    /** Still this long (every joint under `calm` rad/s, the head too) and they stop being worked out. */
    calm: 0.25,
    sleepAfter: 1.2,
  },
  /** Bend of each joint when the hand is all the way down, wedging them apart. */
  wedge: [0.17, 0.1, 0.08, 0.06],
  /** Each joint's turn rate (rad/s) as they are let go, and how much it varies. */
  fling: [4.5, 8, 11, 13],
  vary: 0.3,
  /** How far the torn edge is crushed down where the hand went through, metres. */
  crush: 0.011,
  /** The fountain out of the canyon: seconds it goes, drops a second at full pressure, and their speed up out of him. */
  fountain: { seconds: 0.85, rate: 230, speed: 3.3, beat: 3.4 },
  /** Each half's brain: seconds after the opening it starts to slide (left, right), how long it slides, and how fast it picks up. */
  brain: { at: [0.08, 0.24], slide: 0.24, pull: 3.2 },
} as const;

const N = 4;
const Q = 16;
/** Rings along a strand, and sides round it. */
const RINGS = 8;
const SIDES = 5;

export interface Joints {
  th: Float64Array;
  om: Float64Array;
}

interface Column extends Joints {
  /** The spine of the half at Q + 1 heights: out from the fold, up from the floor, and the turn there. */
  cx: Float32Array;
  cy: Float32Array;
  ct: Float32Array;
}

interface Deformed {
  geometry: THREE.BufferGeometry;
  rest: Float32Array;
  restNormal: Float32Array;
  restQuat: Float32Array | null;
  crush: Float32Array;
}

interface Flap {
  geo: FlapGeometry;
  side: 1 | -1;
  parts: Deformed[];
  /** His brain's half on this side: its mesh, how far it has slid and how fast, and whether it has fallen out. */
  brain: THREE.Mesh;
  slid: THREE.Vector3;
  slideSpeed: number;
  spilt: boolean;
  /** [back, front] */
  columns: [Column, Column];
}

interface Strand {
  y: number;
  z: number;
  /** Rest ends: on his left half's wall and his right's. */
  a: THREE.Vector3;
  b: THREE.Vector3;
  limit: number;
  radius: number;
  broken: boolean;
}

interface Canyon {
  char: CharacterInstance;
  epoch: number;
  head: THREE.Bone;
  geo: CanyonGeometry;
  group: THREE.Group;
  plug: THREE.InstancedMesh;
  inside: THREE.Object3D[];
  flaps: [Flap, Flap];
  strands: Strand[];
  strandMesh: THREE.Mesh;
  /** `split` has put it on him. */
  on: boolean;
  carve: number;
  opened: boolean;
  openedAt: number;
  born: number;
  floorY: number;
  asleep: boolean;
  still: number;
  /** The fold's place in the world on the last two frames, for the head's acceleration. */
  p1: THREE.Vector3;
  p2: THREE.Vector3;
  samples: number;
  accel: THREE.Vector3;
  carveBits: number;
  /** Drops of the fountain owed. */
  spout: number;
  queue: { at: number; run: () => void }[];
}

/** A head being cut, a piece a frame. */
interface Pending {
  char: CharacterInstance;
  epoch: number;
  head: THREE.Bone;
  steps: Generator<void, CanyonGeometry, void>;
}

interface Loose {
  pivot: THREE.Group;
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  floor: number;
  half: number;
  born: number;
  live: boolean;
  /** A brain: it slaps down wet, flattens and stays; a helmet's half clatters and bounces. */
  soft: boolean;
}

const _m = new THREE.Matrix4();
const _mi = new THREE.Matrix4();
const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _g = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qi = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _color = new THREE.Color();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _down = new THREE.Vector3(0, -1, 0);
const EMPTY = new THREE.BufferGeometry();

let farRegistered = false;
function registerFar(): void {
  if (farRegistered) return;
  farRegistered = true;
  registerFarPropGeometry(mesh => (mesh.userData.canyonFar as THREE.BufferGeometry | undefined) ?? null);
}

/**
 * One sub-step of a half's two chains (back and front) under a pull of `gd` outward and `gy` up (m/s^2, the head's own
 * axes: gravity less its acceleration). Joint 0 is on the jaw; every angle is from upright, outward positive. Pure.
 */
export function swingFlap(columns: readonly [Joints, Joints], gd: number, gy: number, h: number): void {
  const T = CanyonTuning.sim;
  for (let k = 0; k < 2; k++) {
    const col = columns[k]!, other = columns[1 - k]!;
    for (let j = 0; j < N; j++) {
      const th = col.th[j]!;
      const rel = th - (j > 0 ? col.th[j - 1]! : 0);
      const soft = k === 1 ? T.front : 1;
      let a = (gd * Math.cos(th) - gy * Math.sin(th)) / T.lever;
      a -= T.stiffness[j]! * soft * (rel - T.bend[j]!);
      // The joint above pulls back on this one.
      if (j + 1 < N) a += T.stiffness[j + 1]! * soft * (col.th[j + 1]! - th - T.bend[j + 1]!) * 0.45;
      a -= T.damping * col.om[j]!;
      if (j > 0) a -= T.rubbing * (col.om[j]! - col.om[j - 1]!);
      a += T.couple * (other.th[j]! - th);
      col.om[j]! += a * h;
    }
    for (let j = 0; j < N; j++) {
      col.th[j]! += col.om[j]! * h;
      const prev = j > 0 ? col.th[j - 1]! : 0;
      const range = j > 0 ? T.joint : T.root;
      const lo = prev + range[0], hi = Math.min(T.most, prev + range[1]);
      if (col.th[j]! < lo || col.th[j]! > hi) {
        col.th[j] = clamp(col.th[j]!, lo, hi);
        // A slap, not a stop: some of the speed comes back.
        col.om[j] = -col.om[j]! * T.bounce;
      }
    }
  }
}

const column = (): Column => ({ th: new Float64Array(N), om: new Float64Array(N), cx: new Float32Array(Q + 1), cy: new Float32Array(Q + 1), ct: new Float32Array(Q + 1) });

/** The turn at share `u` (0 floor, 1 crown) of a half, from its four joints. */
function turnAt(th: Float64Array, u: number): number {
  const f = u * N - 0.5;
  if (f <= 0) return th[0]! * (0.72 + 0.28 * clamp(f * 2 + 1));
  if (f >= N - 1) return th[N - 1]!;
  const i = Math.floor(f);
  return th[i]! + (th[i + 1]! - th[i]!) * (f - i);
}

/** Lays the spine of a half out from its joints' angles. `length`: floor to crown, metres. */
function layColumn(c: Column, length: number): void {
  let x = 0, y = 0;
  const step = length / Q;
  c.cx[0] = 0;
  c.cy[0] = 0;
  c.ct[0] = turnAt(c.th, 0);
  for (let i = 1; i <= Q; i++) {
    const mid = turnAt(c.th, (i - 0.5) / Q);
    x += Math.sin(mid) * step;
    y += Math.cos(mid) * step;
    c.cx[i] = x;
    c.cy[i] = y;
    c.ct[i] = turnAt(c.th, i / Q);
  }
}

/** Where a point of a half is now: its rest place `x y z` bent by the half's two columns, into `out` (x, y, z, turn). */
function bendPoint(flap: Flap, canyon: Canyon, x: number, y: number, z: number, out: { x: number; y: number; turn: number }): void {
  const shape = canyon.geo.shape;
  const floor = shape.bottom;
  const length = shape.m.top - floor;
  const side = flap.side;
  const h = y - floor;
  const f = clamp(h / length) * Q;
  const i = Math.min(Q - 1, Math.floor(f)), t = f - i;
  // Front and back of the half each ride their own chain, shared by depth.
  let w = clamp((z - (shape.zc - 0.05 * shape.m.s)) / (0.1 * shape.m.s));
  w = w * w * (3 - 2 * w);
  const [back, front] = flap.columns;
  const bx = back.cx[i]! + (back.cx[i + 1]! - back.cx[i]!) * t, fx = front.cx[i]! + (front.cx[i + 1]! - front.cx[i]!) * t;
  const by = back.cy[i]! + (back.cy[i + 1]! - back.cy[i]!) * t, fy = front.cy[i]! + (front.cy[i + 1]! - front.cy[i]!) * t;
  const bt = back.ct[i]! + (back.ct[i + 1]! - back.ct[i]!) * t, ft = front.ct[i]! + (front.ct[i + 1]! - front.ct[i]!) * t;
  const turn = bt + (ft - bt) * w;
  const pivot = flap.geo.pivotBack + (flap.geo.pivotFront - flap.geo.pivotBack) * w;
  const e = side * x - pivot;
  const cos = Math.cos(turn), sin = Math.sin(turn);
  out.x = side * (pivot + bx + (fx - bx) * w + e * cos);
  // A point under the floor line (a tear's low tooth) keeps its own depth under it; one over the crown, its own height.
  out.y = floor + by + (fy - by) * w - e * sin + Math.min(0, h) * cos + Math.max(0, h - length) * cos;
  out.turn = turn;
}
const _bent = { x: 0, y: 0, turn: 0 };
/** What a half may not pass into. */
const SHOULDERS = [B.upperArmL, B.upperArmR, B.chest] as const;

export class HeadCanyonField {
  private readonly canyons: Canyon[] = [];
  private readonly pending: Pending[] = [];
  private readonly loose: Loose[] = [];
  private nextLoose = 0;
  private serial = 0;
  /** For tests and the dev panel. */
  readonly made = { canyons: 0, brains: 0, helmets: 0 };

  constructor(
    private readonly ctx: Ctx,
    private readonly blood: BloodField,
    private readonly chunks: ChunkField,
    private readonly spurts: SpurtField,
    private readonly surfaceBlood: SurfaceBloodField,
    private readonly patch: () => StumpPatch | undefined,
  ) {}

  /** Compiles the moving insides' shader at load, off in the dark. */
  warm(fit: { neckColor: THREE.ColorRepresentation; headColor: THREE.ColorRepresentation; look?: 'fresh' | 'dead' }): void {
    const scene = this.ctx.render?.scene;
    if (!scene) return;
    const soup = new Soup();
    tube(soup, [new THREE.Vector3(), new THREE.Vector3(0, 0.01, 0)], () => 0.005, (_p, out) => tissue.muscle(out), { sides: 3 });
    const g = soup.geometry();
    g.setAttribute('aRest', new THREE.BufferAttribute((g.getAttribute('position').array as Float32Array).slice(), 3));
    const dummy = new THREE.Mesh(g, stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look, rest: true }, this.patch()));
    // A torn limb uses this same grain in the post-decal pass. Its transparent material
    // selects another program, so draw both variants on the same throwaway geometry.
    if ((this.ctx.render.qualityLevel ?? 0) >= 2) {
      const fold = foldMesh(this.patch(), g);
      fold.frustumCulled = false;
      dummy.add(fold);
    }
    dummy.position.y = -500;
    dummy.frustumCulled = false;
    dummy.onAfterRender = () => {
      dummy.onAfterRender = () => {};
      queueMicrotask(() => {
        dummy.removeFromParent();
        g.dispose();
      });
    };
    scene.add(dummy);
  }

  /**
   * The head cut and filled ahead of the blow, as he stands now: baked at once, then cut a piece a frame (`update`), so no
   * frame pays for all of it. False on a body with no head to cut.
   */
  prepare(char: CharacterInstance): boolean {
    if (this.find(char) || this.waiting(char)) return true;
    const head = char.bones[B.head];
    if (!head || char.severed.has('head') || !char.standIn || !char.bakePose || char.hasStandIn?.(B.head)) return false;
    const baked = this.bakeHead(char, head);
    if (!baked) return false;
    registerFar();
    this.pending.push({ char, epoch: epochOf(char), head, steps: canyonSteps(baked.skin, baked.measure, 1 + (this.serial++ % 7)) });
    return true;
  }

  private waiting(char: CharacterInstance): Pending | undefined {
    return this.pending.find(p => p.char === char && p.epoch === epochOf(char));
  }

  /** One piece of a head being cut; true when that finished it. */
  private advance(p: Pending): boolean {
    const r = p.steps.next();
    if (!r.done) return false;
    this.pending.splice(this.pending.indexOf(p), 1);
    this.canyons.push(this.assemble(p.char, p.head, r.value));
    return true;
  }

  /** The blow lands: the cut head takes the place of his, looking whole, and whatever he wears on it comes apart in two. */
  split(char: CharacterInstance, also?: readonly THREE.Object3D[]): boolean {
    if (!this.find(char)) {
      if (!this.prepare(char)) return false;
      // Whatever is left of the cut, now.
      const p = this.waiting(char)!;
      while (!this.advance(p));
    }
    const c = this.find(char)!;
    if (c.on) return true;
    char.root.updateMatrixWorld(true);
    this.splitGear(c, also);
    if (!char.standIn!(B.head, c.group, true)) {
      this.drop(c);
      return false;
    }
    c.on = true;
    c.born = this.ctx.time.elapsed;
    const hit = this.ctx.physics.raycastInto(_v.setFromMatrixPosition(c.head.matrixWorld), _down, 4, CG.World, _hit);
    c.floorY = hit ? _hit.point.y : char.root.position.y;
    this.made.canyons++;
    // Too many still moving: the oldest stays as it lies.
    let moving = 0;
    for (let i = this.canyons.length - 1; i >= 0; i--) {
      const o = this.canyons[i]!;
      if (!o.on || o.asleep) continue;
      if (++moving > CanyonTuning.max) o.asleep = true;
    }
    return true;
  }

  /** The hand `depth` of the way from the crown to the tongue (0..1). It only ever goes down. */
  carve(char: CharacterInstance, depth: number): void {
    const c = this.find(char);
    if (!c?.on || c.opened) return;
    const d = clamp(depth);
    if (d <= c.carve) return;
    const first = c.carve === 0;
    c.carve = d;
    const shape = c.geo.shape;
    const front = shape.m.top + 0.004 - (shape.m.top + 0.004 - shape.bottom) * d;
    // The plug above the hand is gone: its triangles are in order of height.
    const hs = c.geo.plugHeights;
    let lo = 0, hi = hs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (hs[mid]! < front) lo = mid + 1;
      else hi = mid;
    }
    c.plug.geometry.setDrawRange(0, d >= 1 ? 0 : lo * 3);
    if (first) for (const o of c.inside) o.visible = true;
    for (const f of c.flaps) {
      for (let k = 0; k < 2; k++) {
        const col = f.columns[k]!;
        for (let j = 0; j < N; j++) col.th[j] = CanyonTuning.wedge[j]! * d * d;
      }
    }
    this.pose(c);
    this.carveBits(c, front);
  }

  /** The halves are let go. */
  open(char: CharacterInstance): void {
    const c = this.find(char);
    if (!c?.on || c.opened) return;
    this.carve(char, 1);
    c.opened = true;
    c.asleep = false;
    c.openedAt = this.ctx.time.elapsed;
    const V = CanyonTuning.vary;
    for (const f of c.flaps) {
      for (let k = 0; k < 2; k++) {
        const col = f.columns[k]!;
        const own = 1 + rand(-V, V);
        for (let j = 0; j < N; j++) col.om[j] = CanyonTuning.fling[j]! * own * (1 + rand(-V, V) * 0.5);
      }
    }
    this.burst(c);
  }

  /** Is his head split (for tests, the scene's metrics and the dev panel)? */
  state(char: CharacterInstance): { on: boolean; carve: number; opened: boolean; asleep: boolean; turns: number[]; strands: number } | null {
    const c = this.find(char);
    if (!c) return null;
    return {
      on: c.on, carve: c.carve, opened: c.opened, asleep: c.asleep,
      turns: c.flaps.map(f => (f.columns[0].th[N - 1]! + f.columns[1].th[N - 1]!) / 2),
      strands: c.strands.filter(s => !s.broken).length,
    };
  }

  update(dt: number): void {
    const now = this.ctx.time.elapsed;
    const p = this.pending[0];
    if (p) {
      if (epochOf(p.char) !== p.epoch || p.char.severed.has('head')) this.pending.shift();
      else this.advance(p);
    }
    for (let i = this.canyons.length - 1; i >= 0; i--) {
      const c = this.canyons[i]!;
      // The body went back to its pool, or the stand-in is no longer on it (another took the head's place).
      if (epochOf(c.char) !== c.epoch || (c.on && (c.group.parent !== c.head || !c.char.hasStandIn?.(B.head)))) {
        this.drop(c);
        continue;
      }
      if (!c.on) continue;
      while (c.queue.length > 0 && c.queue[0]!.at <= now) c.queue.shift()!.run();
      if (c.opened && dt > 0) {
        this.simulate(c, dt);
        this.fountain(c, dt);
      }
    }
    this.updateLoose(dt, now);
  }

  forget(char: CharacterInstance): void {
    const p = this.pending.findIndex(x => x.char === char);
    if (p >= 0) this.pending.splice(p, 1);
    const c = this.find(char);
    if (c) this.drop(c);
  }

  clear(): void {
    this.pending.length = 0;
    while (this.canyons.length > 0) this.drop(this.canyons[this.canyons.length - 1]!);
    for (const l of this.loose) this.dropLoose(l);
  }

  // -------------------------------------------------------------------------------------------

  private find(char: CharacterInstance): Canyon | undefined {
    for (const c of this.canyons) if (c.char === char && c.epoch === epochOf(char)) return c;
    return undefined;
  }

  private drop(c: Canyon): void {
    const i = this.canyons.indexOf(c);
    if (i >= 0) this.canyons.splice(i, 1);
    c.queue.length = 0;
    c.group.removeFromParent();
    c.group.traverse(o => {
      const m = o as THREE.InstancedMesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      if (m.isInstancedMesh) m.dispose();
    });
    c.geo.proxy.dispose();
  }

  /** The head's own skin out of his baked pose, in head space, with its measure. */
  private bakeHead(char: CharacterInstance, head: THREE.Bone): { skin: HeadSkin; measure: HeadMeasure } | null {
    char.root.updateMatrixWorld(true);
    const g = char.bakePose(false, true);
    const si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    const pos = g.getAttribute('position'), nor = g.getAttribute('normal'), quat = g.getAttribute('aSkinQuat');
    const col = g.getAttribute('aColor'), mat = g.getAttribute('aMat'), uv = g.getAttribute('uv');
    const index = g.getIndex();
    if (!si || !sw || !pos || !index) {
      g.dispose();
      return null;
    }
    head.updateWorldMatrix(true, false);
    _mi.copy(head.matrixWorld).invert();
    head.matrixWorld.decompose(_v, _q, _s);
    _qi.copy(_q).invert();
    const n = pos.count;
    const weight = new Float32Array(n);
    const swa = sw.array as Uint8Array, sia = si.array as Uint8Array;
    for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) if (sia[i * 4 + k] === B.head) weight[i]! += swa[i * 4 + k]! / 255;
    const tris: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t), b = index.getX(t + 1), c = index.getX(t + 2);
      if (Math.max(weight[a]!, weight[b]!, weight[c]!) >= CanyonTuning.headWeight) tris.push(a, b, c);
    }
    if (tris.length === 0) {
      g.dispose();
      return null;
    }
    const position = new Float32Array(n * 3), normal = new Float32Array(n * 3), quats = new Float32Array(n * 4);
    const done = new Uint8Array(n);
    const s = char.rig.height / 1.85;
    let top = -Infinity;
    for (const v of tris) {
      if (done[v]) continue;
      done[v] = 1;
      _v.fromBufferAttribute(pos, v).applyMatrix4(_mi);
      position[v * 3] = _v.x; position[v * 3 + 1] = _v.y; position[v * 3 + 2] = _v.z;
      if (weight[v]! >= 0.5) top = Math.max(top, _v.y);
      _v.fromBufferAttribute(nor, v).applyQuaternion(_qi);
      normal[v * 3] = _v.x; normal[v * 3 + 1] = _v.y; normal[v * 3 + 2] = _v.z;
      _q.fromBufferAttribute(quat, v).premultiply(_qi);
      quats[v * 4] = _q.x; quats[v * 4 + 1] = _q.y; quats[v * 4 + 2] = _q.z; quats[v * 4 + 3] = _q.w;
    }
    // A crest or an aerial is not his skull.
    top = Math.min(top, 0.215 * s);
    let halfW = 0, zFront = -Infinity, zBack = Infinity;
    for (const v of tris) {
      const x = position[v * 3]!, y = position[v * 3 + 1]!, z = position[v * 3 + 2]!;
      if (weight[v]! < 0.5 || y < top - 0.13 * s || y > top - 0.045 * s) continue;
      halfW = Math.max(halfW, Math.abs(x));
      zFront = Math.max(zFront, z);
      zBack = Math.min(zBack, z);
    }
    const measure: HeadMeasure = {
      top, s,
      halfW: clamp(halfW || 0.09 * s, 0.07 * s, 0.11 * s),
      zFront: clamp(Number.isFinite(zFront) ? zFront : 0.11 * s, 0.07 * s, 0.13 * s),
      zBack: clamp(Number.isFinite(zBack) ? zBack : -0.11 * s, -0.13 * s, -0.07 * s),
    };
    const skin: HeadSkin = {
      position, normal, quat: quats,
      color: col.array as Uint8Array, mat: mat.array as Uint8Array, uv: uv ? (uv.array as Uint16Array) : null,
      index: tris,
    };
    g.dispose();
    return { skin, measure };
  }

  /** The meshes of a split head, not yet on him. */
  private assemble(char: CharacterInstance, head: THREE.Bone, geo: CanyonGeometry): Canyon {
    const fit = fitFor(char.archetype, char.rig.height / 1.85);
    const meat = stumpMaterial({ neck: fit.neckColor, head: fit.headColor, look: fit.look, rest: true }, this.patch());
    const group = new THREE.Group();
    group.name = 'headCanyon';
    const skinMesh = (g: THREE.BufferGeometry): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(g, char.skinMaterial, 1);
      mesh.setMatrixAt(0, _m.identity());
      mesh.setColorAt(0, burnTint(_color, 0, 0, this.ctx.time.elapsed, 0));
      mesh.frustumCulled = false;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.canyonFar = EMPTY;
      group.add(mesh);
      return mesh;
    };
    const meatMesh = (g: THREE.BufferGeometry): THREE.Mesh => {
      const mesh = new THREE.Mesh(g, meat);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.userData.canyonFar = EMPTY;
      group.add(mesh);
      return mesh;
    };
    const base = skinMesh(geo.base);
    base.userData.canyonFar = geo.proxy;
    const floor = meatMesh(geo.floor);
    const plug = skinMesh(geo.plug);
    const inside: THREE.Object3D[] = [floor];
    const s = geo.shape.m.s;
    const deformed = (g: THREE.BufferGeometry, quat: boolean): Deformed => {
      const p = g.getAttribute('position').array as Float32Array;
      const rest = p.slice();
      const crush = new Float32Array(p.length / 3);
      for (let i = 0; i < crush.length; i++) {
        const x = rest[i * 3]!, y = rest[i * 3 + 1]!, z = rest[i * 3 + 2]!;
        const near = clamp(1 - Math.max(0, geo.shape.field(x, y, z)) / (0.018 * s));
        const high = clamp((y - geo.shape.bottom - 0.08 * s) / Math.max(0.02, geo.shape.m.top - geo.shape.bottom - 0.08 * s));
        crush[i] = near * high * CanyonTuning.crush * s;
      }
      (g.getAttribute('position') as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      return {
        geometry: g, rest, crush,
        restNormal: (g.getAttribute('normal').array as Float32Array).slice(),
        restQuat: quat ? (g.getAttribute('aSkinQuat').array as Float32Array).slice() : null,
      };
    };
    const flaps = geo.flaps.map(f => {
      skinMesh(f.skin);
      const m = meatMesh(f.meat);
      const brain = meatMesh(f.brain);
      inside.push(m, brain);
      const flap: Flap = {
        geo: f, side: f.side, parts: [deformed(f.skin, true), deformed(f.meat, false), deformed(f.brain, false)], columns: [column(), column()],
        brain, slid: new THREE.Vector3(), slideSpeed: 0, spilt: false,
      };
      for (const c of flap.columns) layColumn(c, geo.shape.m.top - geo.shape.bottom);
      return flap;
    }) as [Flap, Flap];
    // Strands of flesh across the canyon.
    const strands: Strand[] = geo.strands.map((p, i) => {
      const at = (side: number) => new THREE.Vector3(geo.shape.center(p.y, p.z) + side * (geo.shape.half(p.y, p.z, side) + 0.003 * s), p.y, p.z);
      return { y: p.y, z: p.z, a: at(1), b: at(-1), limit: (0.085 + 0.075 * ((i * 0.618) % 1)) * s, radius: (0.0021 + 0.0022 * ((i * 0.382) % 1)) * s, broken: false };
    });
    const soup = new Soup();
    const flat: THREE.Vector3[] = [];
    for (let i = 0; i < RINGS; i++) flat.push(new THREE.Vector3(i * 0.001, 0, 0));
    for (let i = 0; i < strands.length; i++) {
      // Two lengths a strand: one while it holds, and each end's tail once it has parted.
      for (let half = 0; half < 2; half++) tube(soup, flat, () => 0.001, (_p, out, j) => (j % 3 === 1 ? tissue.vein(out) : tissue.muscle(out, 0.75).blood(0.55)), { sides: SIDES, start: 'open', end: 'open' });
    }
    const strandGeo = soup.geometry();
    strandGeo.setAttribute('aRest', new THREE.BufferAttribute((strandGeo.getAttribute('position').array as Float32Array).slice(), 3));
    const strandMesh = meatMesh(strandGeo);
    inside.push(strandMesh);
    // The arms' own pass draws these too (`setViewOccluder`): its shaders linked before the hand gets there.
    this.ctx.render?.warmViewOccluder?.(group);
    for (const o of inside) o.visible = false;
    return {
      char, epoch: epochOf(char), head, geo, group, plug, inside, flaps, strands, strandMesh,
      on: false, carve: 0, opened: false, openedAt: 0, born: this.ctx.time.elapsed, floorY: 0, asleep: false, still: 0,
      p1: new THREE.Vector3(), p2: new THREE.Vector3(), samples: 0, accel: new THREE.Vector3(), carveBits: 0, spout: 0, queue: [],
    };
  }

  // -------------------------------------------------------------------------------------------
  // The halves
  // -------------------------------------------------------------------------------------------

  private simulate(c: Canyon, dt: number): void {
    const T = CanyonTuning.sim;
    const shape = c.geo.shape;
    c.head.updateWorldMatrix(true, false);
    // The fold's place, and the head's acceleration from it.
    const at = _v.set(0, shape.bottom, shape.zc).applyMatrix4(c.head.matrixWorld);
    if (c.samples >= 2) {
      _a.copy(at).addScaledVector(c.p1, -2).add(c.p2).multiplyScalar(1 / (dt * dt)).clampLength(0, T.maxAccel);
      c.accel.lerp(_a, Math.min(1, dt * 22));
    }
    const moved = c.samples >= 1 ? at.distanceTo(c.p1) / dt : 1;
    c.p2.copy(c.p1);
    c.p1.copy(at);
    c.samples++;
    if (c.asleep) {
      if (moved < 0.25) return;
      c.asleep = false;
      c.still = 0;
    }
    c.head.matrixWorld.decompose(_v2, _q, _s);
    _qi.copy(_q).invert();
    _g.set(0, -9.81, 0).addScaledVector(c.accel, -T.inertia).applyQuaternion(_qi);

    const steps = T.substeps;
    const h = Math.min(dt, 1 / 30) / steps;
    let fastest = 0;
    for (const f of c.flaps) {
      const gd = f.side * _g.x, gy = _g.y;
      for (let step = 0; step < steps; step++) swingFlap(f.columns, gd, gy, h);
      this.collide(c, f);
      for (let k = 0; k < 2; k++) for (let j = 0; j < N; j++) fastest = Math.max(fastest, Math.abs(f.columns[k]!.om[j]!));
      this.slideBrain(c, f, dt);
    }
    this.pose(c);
    if (fastest < T.calm && moved < 0.08 && this.ctx.time.elapsed - c.openedAt > 1) {
      c.still += dt;
      if (c.still > T.sleepAfter) c.asleep = true;
    } else c.still = 0;
  }

  /**
   * Blood shooting straight up out of the canyon, pushed by a heart that has not heard yet: fine bright drops in beats,
   * weaker each time. The engine's fat arterial drops are not used: this close they read as flat red coins.
   */
  private fountain(c: Canyon, dt: number): void {
    const F = CanyonTuning.fountain;
    const since = this.ctx.time.elapsed - c.openedAt;
    if (since > F.seconds) return;
    const { fx } = this.ctx;
    if (!fx.bloodJetDrop) return;
    const shape = c.geo.shape;
    const s = shape.m.s;
    const beat = 0.5 + 0.5 * Math.abs(Math.cos(since * Math.PI * F.beat));
    const pressure = (1 - 0.65 * (since / F.seconds)) * beat;
    c.spout += F.rate * pressure * dt;
    for (; c.spout >= 1; c.spout--) {
      const from = this.world(c, rand(-0.012, 0.012) * s, shape.bottom + 0.025 * s, shape.zc + rand(-0.03, 0.012) * s, _a);
      // Up out of him, a little away from whoever stands over it.
      const v = this.axis(c, rand(-0.2, 0.2), 1, rand(-0.34, -0.06), _b).multiplyScalar(F.speed * (0.45 + 0.65 * pressure) * rand(0.7, 1.15));
      fx.bloodJetDrop(from, v, rand(0.45, 0.72), c.floorY);
    }
  }

  /** His brain's half slides down out of its side of the skull, and comes away as a loose piece. `_g` is down, in head space. */
  private slideBrain(c: Canyon, f: Flap, dt: number): void {
    if (f.spilt) return;
    const T = CanyonTuning.brain;
    const since = this.ctx.time.elapsed - c.openedAt - T.at[f.side > 0 ? 0 : 1]!;
    if (since <= 0) return;
    f.slideSpeed += T.pull * dt;
    _a.copy(_g).normalize();
    // Down its own half's slope, and out the front and side rather than back into him.
    _a.x += f.side * 0.5;
    _a.z += 0.55;
    f.slid.addScaledVector(_a.normalize(), f.slideSpeed * dt);
    if (since < T.slide) return;
    f.spilt = true;
    const shape = c.geo.shape;
    const s = shape.m.s;
    // Off him as it is drawn this instant, and down: the very thing that was in his skull.
    c.head.updateWorldMatrix(true, false);
    const mesh = f.brain;
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const box = new THREE.Box3().setFromBufferAttribute(pos);
    const mid = box.getCenter(new THREE.Vector3());
    const p = this.world(c, mid.x, mid.y, mid.z, new THREE.Vector3());
    const v = this.axis(c, _a.x, _a.y, _a.z, new THREE.Vector3()).multiplyScalar(Math.max(0.5, f.slideSpeed * 0.8));
    // Wide of his own shoulders.
    v.addScaledVector(this.axis(c, f.side, 0, 0.5, new THREE.Vector3()), rand(0.45, 0.65));
    v.y += rand(0.3, 0.55);
    const spin = this.axis(c, rand(-0.4, 0.4), 0, -f.side, new THREE.Vector3()).multiplyScalar(rand(3, 5.5));
    mesh.updateWorldMatrix(true, false);
    const l = this.takeLoose();
    mesh.matrixWorld.decompose(_v, l.pivot.quaternion, l.pivot.scale);
    mesh.removeFromParent();
    this.launch(l, mesh.geometry, mesh.material as THREE.Material, mid, p, v, spin, c.floorY, 0.02 * s, true);
    c.inside.splice(c.inside.indexOf(mesh), 1);
    this.blood.spray(p, _v.copy(v).normalize(), 6, 1.2, 0.6, 0.012);
    this.ctx.audio.play('flesh_slosh', { position: p, volume: 0.6, pitch: 1.15 });
    this.made.brains++;
  }

  /** Keeps each half off the floor and out of his own shoulders. */
  private collide(c: Canyon, f: Flap): void {
    const length = c.geo.shape.m.top - c.geo.shape.bottom;
    for (let k = 0; k < 2; k++) {
      const col = f.columns[k]!;
      for (let j = 1; j < N; j++) {
        const now = this.depthAt(c, f, k, j, 0);
        if (now <= 0) continue;
        const up = this.depthAt(c, f, k, j, 0.12), down = this.depthAt(c, f, k, j, -0.12);
        const best = Math.min(up, down);
        if (best >= now) continue;
        const turn = (up < down ? 0.12 : -0.12) * Math.min(1, now / (now - best));
        for (let n = j; n < N; n++) col.th[n]! += turn;
        col.om[j]! *= 0.4;
      }
      layColumn(col, length);
    }
  }

  /** Metres the end of joint `j` of chain `k` sits in the floor or his shoulders, with that joint turned `turn` more. */
  private depthAt(c: Canyon, f: Flap, k: number, j: number, turn: number): number {
    const shape = c.geo.shape;
    const s = shape.m.s;
    const col = f.columns[k]!;
    const keep = col.th[j]!;
    col.th[j] = keep + turn;
    layColumn(col, shape.m.top - shape.bottom);
    col.th[j] = keep;
    const i = Math.round(((j + 1) / N) * Q);
    const pivot = k === 0 ? f.geo.pivotBack : f.geo.pivotFront;
    _b.set(f.side * (pivot + col.cx[i]!), shape.bottom + col.cy[i]!, shape.zc + (k === 0 ? -0.045 : 0.045) * s).applyMatrix4(c.head.matrixWorld);
    let deep = c.floorY + 0.022 - _b.y;
    for (const bone of SHOULDERS) {
      const o = c.char.bones[bone];
      if (o) deep = Math.max(deep, (bone === B.chest ? 0.13 : 0.095) * s - _b.distanceTo(_v3.setFromMatrixPosition(o.matrixWorld)));
    }
    return deep;
  }

  /** Moves the halves' vertices (and the strands) to where their joints are now. */
  private pose(c: Canyon): void {
    const shape = c.geo.shape;
    const length = shape.m.top - shape.bottom;
    const front = shape.m.top + 0.004 - (shape.m.top + 0.004 - shape.bottom) * c.carve;
    for (const f of c.flaps) {
      for (const col of f.columns) layColumn(col, length);
      // The lip over the skin is only there where the hand has been.
      const lipFrom = f.geo.lipFrom;
      for (let p = 0; p < f.parts.length; p++) {
        const part = f.parts[p]!;
        // The brain (the last part) goes with the half, and off it as it slides out.
        const slid = p === 2 ? f.slid : null;
        if (p === 2 && f.spilt) continue;
        const pos = part.geometry.getAttribute('position') as THREE.BufferAttribute;
        const nor = part.geometry.getAttribute('normal') as THREE.BufferAttribute;
        const out = pos.array as Float32Array, outN = nor.array as Float32Array;
        const quat = part.restQuat ? (part.geometry.getAttribute('aSkinQuat') as THREE.BufferAttribute) : null;
        const outQ = quat ? (quat.array as Float32Array) : null;
        const rest = part.rest, restN = part.restNormal, restQ = part.restQuat;
        const n = part.crush.length;
        for (let i = 0; i < n; i++) {
          const i3 = i * 3;
          let x = rest[i3]!, z = rest[i3 + 2]!;
          let y = rest[i3 + 1]!;
          if (p === 1 && i >= lipFrom && y < front) {
            // Not there yet: drawn in under the skin.
            x *= 0.4;
            y = Math.min(y, front) - 0.03;
            z = shape.zc;
          } else if (y > front) y -= part.crush[i]!;
          bendPoint(f, c, x, y, z, _bent);
          out[i3] = _bent.x + (slid ? slid.x : 0);
          out[i3 + 1] = _bent.y + (slid ? slid.y : 0);
          out[i3 + 2] = z + (slid ? slid.z : 0);
          const cos = Math.cos(_bent.turn), sin = Math.sin(_bent.turn);
          const nd = f.side * restN[i3]!, ny = restN[i3 + 1]!;
          outN[i3] = f.side * (nd * cos + ny * sin);
          outN[i3 + 1] = -nd * sin + ny * cos;
          outN[i3 + 2] = restN[i3 + 2]!;
          if (outQ && restQ) {
            // The skin's own turn, for its object-space normal map: the bend (about z) laid over it.
            const half = (-f.side * _bent.turn) / 2;
            const sz = Math.sin(half), cw = Math.cos(half);
            const i4 = i * 4;
            const qx = restQ[i4]!, qy = restQ[i4 + 1]!, qz = restQ[i4 + 2]!, qw = restQ[i4 + 3]!;
            outQ[i4] = cw * qx - sz * qy;
            outQ[i4 + 1] = cw * qy + sz * qx;
            outQ[i4 + 2] = cw * qz + sz * qw;
            outQ[i4 + 3] = cw * qw - sz * qz;
          }
        }
        pos.needsUpdate = true;
        nor.needsUpdate = true;
        if (quat) quat.needsUpdate = true;
      }
    }
    this.poseStrands(c);
  }

  /** The strands still joining the halves: sagging, thinning, and parting past their length, each end left hanging. */
  private poseStrands(c: Canyon): void {
    const pos = c.strandMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const nor = c.strandMesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const out = pos.array as Float32Array, outN = nor.array as Float32Array;
    c.head.matrixWorld.decompose(_v2, _q, _s);
    const down = _g.set(0, -1, 0).applyQuaternion(_q.invert());
    const [l, r] = c.flaps;
    let base = 0;
    for (const s of c.strands) {
      bendPoint(l, c, s.a.x, s.a.y, s.a.z, _bent);
      const ax = _bent.x, ay = _bent.y, az = s.a.z;
      bendPoint(r, c, s.b.x, s.b.y, s.b.z, _bent);
      const bx = _bent.x, by = _bent.y, bz = s.b.z;
      const span = Math.hypot(bx - ax, by - ay, bz - az);
      if (!s.broken && span > s.limit) {
        s.broken = true;
        _v3.set((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2).applyMatrix4(c.head.matrixWorld);
        this.blood.spray(_v3, _a.set(0, 0.4, 0), 3, 1.1, 0.9, 0.016);
      }
      // Two tubes a strand: one across while it holds; once parted, each is one end's tail.
      for (let half = 0; half < 2; half++) {
        const x0 = half === 0 ? ax : bx, y0 = half === 0 ? ay : by, z0 = half === 0 ? az : bz;
        const thin = Math.max(0.35, Math.min(1.3, Math.sqrt(0.05 / Math.max(0.02, span))));
        for (let ring = 0; ring < RINGS; ring++) {
          const t = ring / (RINGS - 1);
          let x: number, y: number, z: number, radius: number;
          if (s.broken) {
            const hang = t * s.limit * (half === 0 ? 0.3 : 0.22);
            x = x0 + down.x * hang;
            y = y0 + down.y * hang;
            z = z0 + down.z * hang;
            radius = s.radius * (1.05 - 0.9 * t);
          } else if (half === 1) {
            x = bx; y = by; z = bz; radius = 0;
          } else {
            const sag = 4 * t * (1 - t) * (0.014 + Math.max(0, s.limit - span) * 0.16);
            x = ax + (bx - ax) * t + down.x * sag;
            y = ay + (by - ay) * t + down.y * sag;
            z = az + (bz - az) * t + down.z * sag;
            // Thick where it leaves the flesh, a thread in the middle.
            radius = s.radius * thin * (0.45 + 1.1 * (2 * t - 1) ** 2);
          }
          for (let k = 0; k < SIDES; k++) {
            const a = (k / SIDES) * Math.PI * 2;
            const v = (base + ring * SIDES + k) * 3;
            const nx = Math.cos(a) * 0.55, ny = Math.cos(a) * 0.35 + Math.sin(a) * 0.2, nz = Math.sin(a);
            out[v] = x + nx * radius;
            out[v + 1] = y + ny * radius;
            out[v + 2] = z + nz * radius;
            const l = 1 / (Math.hypot(nx, ny, nz) || 1);
            outN[v] = nx * l;
            outN[v + 1] = ny * l;
            outN[v + 2] = nz * l;
          }
        }
        base += RINGS * SIDES;
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
  }

  // -------------------------------------------------------------------------------------------
  // Blood, bits and brain
  // -------------------------------------------------------------------------------------------

  /** A point in head space as it is in the world, into `out`. */
  private world(c: Canyon, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    c.head.updateWorldMatrix(true, false);
    return out.set(x, y, z).applyMatrix4(c.head.matrixWorld);
  }

  private axis(c: Canyon, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    c.head.matrixWorld.decompose(_v3, _q, _s);
    return out.set(x, y, z).normalize().applyQuaternion(_q);
  }

  /** What the hand throws up on its way down. */
  private carveBits(c: Canyon, front: number): void {
    const { fx } = this.ctx;
    const shape = c.geo.shape;
    const step = Math.floor(c.carve * 5);
    if (step <= c.carveBits) return;
    c.carveBits = step;
    const s = shape.m.s;
    const at = this.world(c, 0, front, shape.zc + rand(-0.03, 0.05) * s, new THREE.Vector3());
    for (const side of [1, -1]) {
      const dir = this.axis(c, side * 0.9, 0.75, rand(-0.5, 0.5), new THREE.Vector3());
      this.blood.spray(at, dir, 10, rand(1.8, 3), 0.35, 0.012);
    }
    fx.boneFlecks?.(at, this.axis(c, 0, 1, 0, new THREE.Vector3()), 5);
  }

  /** The halves come apart: blood shoots out, bone flies, and his brain falls out over the next half second. */
  private burst(c: Canyon): void {
    const { fx } = this.ctx;
    const shape = c.geo.shape;
    const s = shape.m.s;
    const up = this.axis(c, 0, 1, 0, new THREE.Vector3());
    const fwd = this.axis(c, 0, 0, 1, new THREE.Vector3());
    const left = this.axis(c, 1, 0, 0, new THREE.Vector3());
    const at = this.world(c, 0, shape.bottom + 0.05 * s, shape.zc, new THREE.Vector3());
    // (No `fx.bloodSpray`: its fan of fast strands passes the eye as big red cones.)
    fx.bloodMist(at, 0.1, 'headburst');
    fx.boneFlecks?.(at, up, 14);
    this.blood.fan(at, up, 1.3);
    this.blood.spray(at, up, 60, 3.6, 0.24, 0.012);
    for (const side of [1, -1]) {
      const dir = new THREE.Vector3().copy(left).multiplyScalar(side).addScaledVector(up, 0.85).normalize();
      this.blood.spray(at, dir, 18, 2.7, 0.3, 0.011);
      this.blood.splatterAlong(at, dir, 4, 4, 0.45);
    }
    this.blood.splatterAlong(at, _v.copy(fwd).negate(), 5, 5, 0.5);
    this.blood.stainBelow(at, 0.9);
    // An artery of the neck torn open on the floor of the canyon: the engine's own rope, which goes on pumping as he falls.
    for (const side of [-1, 1]) {
      const artery = new THREE.Vector3(side * 0.014 * s, shape.bottom + 0.031 * s, shape.zc - 0.009 * s);
      const axis = new THREE.Vector3(side * 0.18, 1, -0.15).normalize();
      this.spurts.start(c.head, artery, axis, c.char.root, side > 0 ? 2.4 : 1.65, side > 0 ? 1.12 : 0.88, 0.16);
    }
    const mid = this.world(c, 0, shape.bottom + 0.012 * s, shape.zc + 0.02 * s, new THREE.Vector3());
    this.blood.bleed(c.head, mid, 9, 0.16, c.char.root);
    this.surfaceBlood.bleedWound(c.char, {
      bone: B.head, point: this.world(c, 0, shape.bottom - 0.005 * s, shape.m.zFront, new THREE.Vector3()), normal: fwd.clone(),
      tier: 3, zone: 'headCanyon', duration: 18, soak: 1, soakMost: 1, withSpurt: false,
    });
    c.char.setBloodiness(Math.max((c.char as { bloodiness?: number }).bloodiness ?? 0, 0.85));

    // Skull and meat thrown out sideways.
    for (let i = 0; i < 4; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const bone = i < 2;
      _v.copy(left).multiplyScalar(side * rand(0.9, 2.1)).addScaledVector(up, rand(1.4, 2.9)).addScaledVector(fwd, rand(-0.9, 0.3));
      this.chunks.spawn(bone ? 'cranium' : 'meat', at.x, at.y, at.z, _v.x, _v.y, _v.z, (bone ? rand(0.015, 0.022) : rand(0.006, 0.009)) * s);
    }
    // The rest of his brain, in smaller lumps off the floor of the canyon (each half's own slides out: `slideBrain`).
    const now = this.ctx.time.elapsed;
    const spill = (delay: number, side: number, size: number, forward: number, speed: number): void => {
      c.queue.push({
        at: now + delay,
        run: () => {
          const p = this.world(c, side * 0.012 * s, shape.bottom + 0.022 * s, shape.zc + forward * s, new THREE.Vector3());
          const v = this.axis(c, side * 0.45, 0.45, 0.85, new THREE.Vector3()).multiplyScalar(speed);
          v.y += rand(0.2, 0.6);
          _q.setFromAxisAngle(_v3.set(0, 1, 0), rand(0, Math.PI * 2));
          this.chunks.spawn('brain', p.x, p.y, p.z, v.x, v.y, v.z, size * s, _q, rand(3, 6));
          this.blood.spray(p, v.clone().normalize(), 4, 1.1, 0.5, 0.011);
          this.made.brains++;
        },
      });
    };
    spill(0.3, 1, 0.032, 0.01, 1.05);
    spill(0.5, -1, 0.028, 0.025, 0.85);
    c.queue.sort((a, b) => a.at - b.at);
  }

  // -------------------------------------------------------------------------------------------
  // His helmet, in two
  // -------------------------------------------------------------------------------------------

  /** Everything worn on his head is split down the same line and thrown, a half each way. His own is hidden until reset. */
  private splitGear(c: Canyon, also?: readonly THREE.Object3D[]): void {
    const char = c.char as CharacterInstance & { shedHeadgear?(out: THREE.Object3D[]): number };
    const gear: THREE.Object3D[] = [];
    char.shedHeadgear?.(gear);
    for (const o of also ?? []) {
      if (!o.visible || o.parent !== c.head || gear.includes(o)) continue;
      o.visible = false;
      gear.push(o);
    }
    c.head.updateWorldMatrix(true, false);
    _mi.copy(c.head.matrixWorld).invert();
    for (const o of gear) {
      const src = o as THREE.Mesh;
      const pos = src.isMesh ? src.geometry.getAttribute('position') : null;
      if (!pos) continue;
      src.updateWorldMatrix(true, false);
      _m.multiplyMatrices(_mi, src.matrixWorld);
      const index = src.geometry.getIndex();
      const count = index ? index.count : pos.count;
      const halves: [number[], number[]] = [[], []];
      for (let t = 0; t < count; t += 3) {
        const ids = [0, 1, 2].map(k => (index ? index.getX(t + k) : t + k));
        let x = 0;
        for (const v of ids) x += _v.fromBufferAttribute(pos, v).applyMatrix4(_m).x / 3;
        halves[x >= 0 ? 0 : 1].push(...ids);
      }
      for (let h = 0; h < 2; h++) {
        if (halves[h]!.length === 0) continue;
        this.throwHalf(c, src, halves[h]!, h === 0 ? 1 : -1);
        this.made.helmets++;
      }
    }
  }

  /** A slot for a piece in the air: the oldest is taken when all are in use. */
  private takeLoose(): Loose {
    if (this.loose.length < 12) {
      const pivot = new THREE.Group();
      const mesh = new THREE.Mesh(EMPTY);
      pivot.add(mesh);
      this.loose.push({ pivot, mesh, vel: new THREE.Vector3(), spin: new THREE.Vector3(), floor: 0, half: 0.05, born: 0, live: false, soft: false });
    }
    const l = this.loose[this.nextLoose % this.loose.length]!;
    this.nextLoose++;
    this.dropLoose(l);
    return l;
  }

  /** Throws a piece: `mid` its middle in its own space, `at` that middle in the world. The slot's pivot has its turn and size. */
  private launch(
    l: Loose, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], mid: THREE.Vector3, at: THREE.Vector3,
    vel: THREE.Vector3, spin: THREE.Vector3, floor: number, half: number, soft: boolean,
  ): void {
    l.mesh.geometry = geometry;
    l.mesh.material = material;
    l.mesh.position.copy(mid).negate();
    l.mesh.castShadow = true;
    l.mesh.frustumCulled = false;
    l.pivot.position.copy(at);
    l.vel.copy(vel);
    l.spin.copy(spin);
    l.floor = floor;
    l.half = half;
    l.soft = soft;
    l.born = this.ctx.time.elapsed;
    l.live = true;
    l.pivot.userData.detachedFrame = this.ctx.time.frame;
    this.ctx.render.scene.add(l.pivot);
  }

  private throwHalf(c: Canyon, src: THREE.Mesh, index: number[], side: number): void {
    const l = this.takeLoose();
    // Its own copy of the buffers, with half the triangles.
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(src.geometry.attributes)) g.setAttribute(name, attr.clone());
    g.setIndex(index);
    const pos = src.geometry.getAttribute('position');
    const box = new THREE.Box3();
    for (const v of index) box.expandByPoint(_v.fromBufferAttribute(pos, v));
    const mid = box.getCenter(new THREE.Vector3());
    src.matrixWorld.decompose(_v, l.pivot.quaternion, l.pivot.scale);
    const at = _v2.copy(mid).applyMatrix4(src.matrixWorld);
    const left = this.axis(c, 1, 0, 0, _a).multiplyScalar(side);
    const fwd = this.axis(c, 0, 0, 1, _b);
    const vel = new THREE.Vector3().copy(left).multiplyScalar(rand(1.9, 2.6)).addScaledVector(fwd, rand(-0.9, -0.3));
    vel.y += rand(1.2, 2);
    const spin = new THREE.Vector3().copy(fwd).multiplyScalar(-side * rand(8, 12));
    const floor = this.ctx.physics.raycastInto(at, _down, 4, CG.World, _hit) ? _hit.point.y : c.char.root.position.y;
    const half = Math.max(0.03, box.getSize(_v).length() * 0.18 * l.pivot.scale.y);
    this.launch(l, g, src.material, mid, at, vel, spin, floor, half, false);
  }

  private updateLoose(dt: number, now: number): void {
    for (const l of this.loose) {
      if (!l.live) continue;
      if (now - l.born > (l.soft ? 30 : 14)) {
        this.dropLoose(l);
        continue;
      }
      if (l.vel.lengthSq() === 0) continue;
      l.vel.y -= 9.81 * dt;
      l.pivot.position.addScaledVector(l.vel, dt);
      const rate = l.spin.length();
      if (rate > 1e-3) l.pivot.quaternion.premultiply(_q.setFromAxisAngle(_v.copy(l.spin).divideScalar(rate), rate * dt));
      if (l.pivot.position.y < l.floor + l.half) {
        l.pivot.position.y = l.floor + l.half;
        if (l.soft) {
          // Wet: it lands, spreads a little and stays.
          this.ctx.audio.play('flesh_slosh', { position: l.pivot.position, volume: 0.45, pitch: 0.9 });
          this.blood.stainBelow(_v.copy(l.pivot.position).setY(l.floor + 0.1), 0.22);
          l.pivot.scale.multiplyScalar(1.04);
          l.vel.set(0, 0, 0);
          continue;
        }
        if (l.vel.y < -1.2) this.ctx.audio.play('gear_rustle', { position: l.pivot.position, volume: 0.5, pitch: 1.3 });
        l.vel.y = -l.vel.y * 0.3;
        l.vel.x *= 0.62;
        l.vel.z *= 0.62;
        l.spin.multiplyScalar(0.55);
        if (l.vel.lengthSq() < 0.06) l.vel.set(0, 0, 0);
      }
    }
  }

  private dropLoose(l: Loose): void {
    if (!l.live) return;
    l.live = false;
    l.pivot.removeFromParent();
    l.mesh.geometry.dispose();
    l.mesh.geometry = EMPTY;
  }
}
