/**
 * What hangs from a torn edge (gore 13): pieces of his own skin with the fat still on them, slabs of muscle, and cloth. Each
 * is cut from the real surface that was in the hole, keeps its texture, and is held by the part of the edge it grew from.
 *
 * A flap is a small sheet of points (4 across, 6 down) with a thickness that never changes: skin a centimetre and more,
 * muscle two, cloth two millimetres. It is solved in the world, so it lags when he turns, swings through and settles. It
 * opens away from the hole, folds back on him under its own weight, lies on what is under it, and keeps some of the bend.
 * Every point of its root is held by the edge beside it: when a later hit takes that edge the point lets go, and when the
 * last has gone the piece drops. Settled, it costs nothing but its two draws and rides on its bone.
 */
import * as THREE from 'three';
import type { FleshFit, FleshOwner } from '../characters/anatomy/flesh';
import { Layer } from '../characters/anatomy/flesh/field';
import { gather, tracePatch, type CutLoop, type CutPoint, type PatchCorner } from '../characters/anatomy/flesh/trace';
import { Flesh as Stuff } from '../characters/anatomy/flesh/walls';
import { patchNormals } from '../characters/anatomy/patchNormals';
import { CG, type Ctx, type RayHit, type WoundHit } from '../core/contracts';
import { Gore13 } from '../core/gore13';
import { mulberry32 } from '../core/math';

const V = THREE.Vector3;
/** Points across and down. */
export const ACROSS = 4, DOWN = 6;
const NODES = ACROSS * DOWN;
/** The solid drawn round them. */
const COLS = 9, ROWS = 13;

export const FlapTuning = {
  /** Flaps a body carries, all bodies carry, and how many are solved at once, by quality level. */
  perBody: 8,
  most: [0, 14, 32, 56],
  live: [0, 6, 14, 26],
  /** Metres from the eye a new one is cut at, and a hanging one is drawn to. */
  cutWithin: 14,
  drawWithin: 34,
  /** Seconds of stillness before it stops being solved. */
  settle: 0.7,
} as const;

interface Kind {
  layer: number;
  thick: number;
  /** Width along the edge and length into the hole, metres. */
  wide: readonly [number, number];
  long: readonly [number, number];
  /** How hard it holds the way it lies, 1/s², at the root; how much of that is left at the tip. */
  hold: number;
  tip: number;
  damp: number;
  /** How far it opens, radians, from lying over the hole. */
  open: readonly [number, number];
  /** Load that tears one root point off. */
  strength: number;
  bend: number;
  /** Share of a bend it keeps. */
  yield: number;
}
const KIND: Record<'skin' | 'muscle' | 'cloth' | 'rubber' | 'plate' | 'rib', Kind> = {
  skin: { layer: Layer.skin, thick: 0.0125, wide: [0.042, 0.105], long: [0.045, 0.15], hold: 150, tip: 0.12, damp: 3.2, open: [1.5, 2.7], strength: 2.6, bend: 0.75, yield: 0.5 },
  muscle: { layer: Layer.muscle, thick: 0.021, wide: [0.032, 0.062], long: [0.035, 0.085], hold: 260, tip: 0.3, damp: 5.5, open: [0.9, 2.0], strength: 3.4, bend: 0.95, yield: 0.35 },
  cloth: { layer: Layer.cloth, thick: 0.0021, wide: [0.05, 0.13], long: [0.06, 0.19], hold: 26, tip: 0.04, damp: 2.1, open: [1.2, 2.6], strength: 1.7, bend: 0.2, yield: 0.15 },
  // Rubber and leather: thick, springs back, hardly keeps a bend.
  rubber: { layer: Layer.cloth, thick: 0.0045, wide: [0.04, 0.09], long: [0.05, 0.12], hold: 90, tip: 0.2, damp: 1.5, open: [0.9, 2.0], strength: 2.8, bend: 0.6, yield: 0.05 },
  // Painted plate: it does not fold. It hangs by what is left of a fixing and knocks about.
  plate: { layer: Layer.cloth, thick: 0.0052, wide: [0.05, 0.1], long: [0.045, 0.1], hold: 34, tip: 0.9, damp: 1.6, open: [0.5, 1.5], strength: 4, bend: 1, yield: 0.2 },
  // A rib broken short, on the meat it is still stuck to.
  rib: { layer: Layer.web, thick: 0.0105, wide: [0.0135, 0.0165], long: [0.045, 0.085], hold: 420, tip: 0.9, damp: 5, open: [0.15, 0.95], strength: 2.2, bend: 1, yield: 0.3 },
};
/** Fibres that still tie a flap to what it was pulled off: how many, and how far each stretches before it goes. */
const TIES = 6, TIE_ROWS = 5, TIE_SNAP = 2.3;
type KindName = keyof typeof KIND;

/** A body or a limb a flap can hang from. */
export interface FlapHost extends FleshOwner {
  readonly bones: readonly THREE.Object3D[];
  readonly mesh?: THREE.SkinnedMesh;
  readonly skinMaterial?: THREE.Material;
  readonly rig?: { bones: readonly { hit?: { from: readonly number[]; to: readonly number[]; radius: number } | null }[] };
  readonly epoch?: number;
  readonly burn?: number;
  readonly fleshSource?: { skin: THREE.BufferGeometry; hidden: Uint8Array | undefined; material: THREE.Material; ribs?: readonly [number, number] };
}

const a = new V(), b = new V(), c = new V(), d = new V(), e = new V(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new V();
const down = new V(0, -1, 0);
/** Upper arms, forearms, thighs and shins. */
const LIMBS = [5, 6, 8, 9, 11, 12, 14, 15];
const floorHit: RayHit = { point: new V(), normal: new V(), distance: 0, collider: null, surface: 'concrete' };
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const mix = (x: number, y: number, t: number) => x + (y - x) * t;
const smooth = (lo: number, hi: number, v: number) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };

/** Catmull-Rom weights of four neighbours and of their slope, at `t` between the middle two, with the ends doubled. */
function spline(t: number, count: number, at: Int32Array, w: Float64Array, dw: Float64Array): void {
  const f = clamp(t, 0, 1) * (count - 1), i = Math.min(count - 2, Math.floor(f)), x = f - i, x2 = x * x, x3 = x2 * x;
  const p = [-0.5 * x3 + x2 - 0.5 * x, 1.5 * x3 - 2.5 * x2 + 1, -1.5 * x3 + 2 * x2 + 0.5 * x, 0.5 * x3 - 0.5 * x2];
  const g = [-1.5 * x2 + 2 * x - 0.5, 4.5 * x2 - 5 * x, -4.5 * x2 + 4 * x + 0.5, 1.5 * x2 - x];
  for (let k = 0; k < 4; k++) { at[k] = clamp(i - 1 + k, 0, count - 1); w[k] = p[k]!; dw[k] = g[k]! * (count - 1); }
}

/** For one place on the sheet: which points pull on it, for its position and for the two ways along it. */
class Lay {
  readonly at: Uint8Array;
  readonly w: Float32Array;
  readonly wu: Float32Array;
  readonly wv: Float32Array;
  constructor(readonly count: number) {
    this.at = new Uint8Array(count * 16);
    this.w = new Float32Array(count * 16);
    this.wu = new Float32Array(count * 16);
    this.wv = new Float32Array(count * 16);
  }
  private static iu = new Int32Array(4); private static iv = new Int32Array(4);
  private static u = new Float64Array(4); private static v = new Float64Array(4); private static du = new Float64Array(4); private static dv = new Float64Array(4);
  set(i: number, u: number, v: number): void {
    const { iu, iv, u: pu, v: pv, du, dv } = Lay;
    spline((u + 1) / 2, ACROSS, iu, pu, du);
    spline(v, DOWN, iv, pv, dv);
    for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
      const o = i * 16 + r * 4 + k;
      this.at[o] = iv[r]! * ACROSS + iu[k]!;
      this.w[o] = pu[k]! * pv[r]!;
      this.wu[o] = du[k]! * pv[r]!;
      this.wv[o] = pu[k]! * dv[r]!;
    }
  }
  /** Position in `out`, unit normal in `n`. */
  read(i: number, p: Float64Array, out: THREE.Vector3, n: THREE.Vector3): void {
    let x = 0, y = 0, z = 0, ux = 0, uy = 0, uz = 0, vx = 0, vy = 0, vz = 0;
    for (let o = i * 16, end = o + 16; o < end; o++) {
      const j = this.at[o]! * 3, px = p[j]!, py = p[j + 1]!, pz = p[j + 2]!, w = this.w[o]!, wu = this.wu[o]!, wv = this.wv[o]!;
      x += px * w; y += py * w; z += pz * w;
      ux += px * wu; uy += py * wu; uz += pz * wu;
      vx += px * wv; vy += py * wv; vz += pz * wv;
    }
    out.set(x, y, z);
    n.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const l = n.length();
    if (l > 1e-12) n.multiplyScalar(1 / l); else n.set(0, 1, 0);
  }
}

interface Root {
  p: CutPoint;
  held: boolean;
  /** Load it has taken. */
  worn: number;
}

export class Flap {
  readonly mesh: THREE.Mesh;
  front?: THREE.Mesh;
  readonly p = new Float64Array(NODES * 3);
  readonly was = new Float64Array(NODES * 3);
  readonly v = new Float64Array(NODES * 3);
  /** Where each point lies when it is fully open, as it left the edge: across, into the hole, out of the body. */
  private readonly pose = new Float64Array(NODES * 3);
  private readonly links: number[] = [];
  private readonly rest: Float32Array;
  private readonly lay: Lay;
  private readonly frontLay?: Lay;
  private readonly half: Float32Array;
  private readonly profile: Float32Array;
  private readonly corners: PatchCorner[] = [];
  private readonly ties: { node: number; u: number; into: number; deep: number; thick: number; length: number; whole: boolean; back: number }[] = [];
  age = 0;
  still = 0;
  /** Seconds since it was last knocked or he last moved with any force. */
  private calm = 0;
  private drift = 0;
  asleep = false;
  /** Loose: nothing holds it any more. */
  free = false;
  restAt = 0;
  floor = -Infinity;
  private probe = 0;
  readonly centre = new V();
  radius = 0.2;
  private readonly sleepMatrix = new THREE.Matrix4();
  private readonly last = new V();
  private lastReady = false;

  /** Laid by with a body that has gone into the far batch: it lies where it lies until he is stood up again. */
  parked = false;

  constructor(public host: FlapHost, public epoch: number, readonly kind: KindName, readonly bone: number, readonly roots: Root[], readonly wide: number, readonly long: number,
      readonly thick: number, readonly lean: boolean, readonly angle: number, readonly seed: number, material: THREE.Material, corners: PatchCorner[] | undefined) {
    const k = KIND[kind];
    // Rolled open: near the root it turns up off the hole, and past that it lies back over the edge.
    for (let r = 0; r < DOWN; r++) {
      let t = 0, o = 0;
      for (let i = 0; i < r; i++) {
        const f = angle * smooth(0, 0.62, (i + 0.6) / (DOWN - 1)), step = long / (DOWN - 1);
        t += Math.cos(f) * step; o += Math.sin(f) * step;
      }
      for (let u = 0; u < ACROSS; u++) {
        const i = (r * ACROSS + u) * 3, curl = Math.abs(u - 1.5) / 1.5;
        this.pose[i] = 0; this.pose[i + 1] = t; this.pose[i + 2] = o + curl * curl * r * long * 0.028;
      }
    }
    const link = (i: number, j: number, firm: number) => this.links.push(i, j, firm);
    for (let r = 0; r < DOWN; r++) for (let u = 0; u < ACROSS; u++) {
      const i = r * ACROSS + u;
      if (r) link(i - ACROSS, i, 1);
      if (u) link(i - 1, i, 1);
      if (r && u) { link(i - ACROSS - 1, i, 0.6); link(i - ACROSS, i - 1, 0.6); }
      if (r > 1) link(i - 2 * ACROSS, i, k.bend);
      if (u > 1) link(i - 2, i, k.bend);
    }
    this.rest = new Float32Array(this.links.length / 3);
    const dx = wide / (ACROSS - 1), dy = long / (DOWN - 1);
    for (let i = 0; i < this.rest.length; i++) {
      const x = this.links[i * 3]!, y = this.links[i * 3 + 1]!;
      this.rest[i] = Math.hypot(((x % ACROSS) - (y % ACROSS)) * dx, (Math.floor(x / ACROSS) - Math.floor(y / ACROSS)) * dy);
    }
    // The solid: a pillow of flesh, thick to near its edges, each edge torn at its own line.
    const n = COLS * ROWS, ties = kind === 'skin' || kind === 'muscle' ? TIES : 0, count = n * 2 + ties * TIE_ROWS * 3, flesh = new Float32Array(count * 4), tint = new Uint8Array(count * 4), restAt = new Float32Array(count * 3), index: number[] = [];
    this.lay = new Lay(n);
    this.half = new Float32Array(n);
    this.profile = new Float32Array(n * 2);
    const tone = roots[1]!.p;
    for (let r = 0; r < ROWS; r++) for (let j = 0; j < COLS; j++) {
      const i = r * COLS + j, v = mix(-0.1, 1, r / (ROWS - 1)), u = j / (COLS - 1) * 2 - 1, side = this.outline(Math.max(0, v)) + (u > 0 ? 1 : -1) * 0.07 * Math.sin(v * 9 + seed);
      const x = u * side, end = v > 0.72 ? this.tipAt(u) : 1, y = Math.min(v, v > 0.72 ? mix(v, 0.72 + (v - 0.72) * end, 1) : v);
      this.lay.set(i, clamp(x, -1.15, 1.15), Math.max(0, y));
      this.half[i] = v < 0 ? v : 0;
      const across = Math.sqrt(Math.max(0, 1 - u ** 6)), along = Math.sqrt(Math.max(0, 1 - clamp((v - 0.8) / 0.2, 0, 1) ** 3));
      const lump = 1 + 0.2 * Math.sin(x * 5.1 + v * 7.3 + seed) + 0.14 * Math.sin(x * 11.3 - v * 13.1 + seed * 2);
      const e = across * along * (kind === 'rib' ? 1 : 1 - 0.32 * smooth(0.3, 1, v));
      this.profile[i * 2] = 0.5 * e;
      this.profile[i * 2 + 1] = 0.5 * e * lump;
      for (let face = 0; face < 2; face++) {
        const o = i + face * n, edge = Math.max(Math.abs(u) ** 5, clamp((v - 0.8) / 0.2, 0, 1) ** 2);
        const fabric = kind === 'cloth' || kind === 'rubber' || kind === 'plate';
        const code = fabric ? Stuff.hem : kind === 'muscle' ? Stuff.muscle : kind === 'rib' ? Stuff.bone : Stuff.skin;
        // Down the section: skin side, pale edge, fat, and shreds of the muscle it was pulled off.
        const at = fabric ? (face ? 0.55 : 0.08) : kind === 'rib' ? (v > 0.93 ? 0.75 : 0.12) : kind === 'muscle' ? mix(face ? 0.7 : 0.2, 0.42, edge) : lean ? (face ? 0.24 + 0.05 * Math.sin(x * 4.3 + v * 5.9 + seed) : 0.12) : face ? mix(0.62 + 0.24 * (0.5 + 0.5 * Math.sin(x * 4.3 + v * 5.9 + seed)), 0.45, edge) : mix(0.12, 0.42, edge);
        flesh.set([code, x * wide * 0.5 + seed * 0.013, at, kind === 'muscle' ? v * long + seed : seed], o * 4);
        if (kind === 'muscle') tint.set([v > 0.9 ? 230 : 0, 0, 0, 0], o * 4);
        else tint.set([clamp(tone.r * 255, 0, 255), clamp(tone.g * 255, 0, 255), clamp(tone.b * 255, 0, 255), tone.kind], o * 4);
        restAt.set([x * wide * 0.5 + seed, v * long, face * 0.03 + seed * 0.7], o * 3);
      }
    }
    for (let r = 0; r + 1 < ROWS; r++) for (let j = 0; j + 1 < COLS; j++) {
      const i = r * COLS + j;
      index.push(i, i + 1, i + COLS, i + 1, i + COLS + 1, i + COLS, i + n, i + n + COLS, i + n + 1, i + n + 1, i + n + COLS, i + n + COLS + 1);
    }
    // Shut round the sides and the tip.
    const seam = (x: number, y: number) => index.push(x, y, x + n, y, y + n, x + n);
    for (let r = 0; r + 1 < ROWS; r++) { seam((r + 1) * COLS, r * COLS); seam(r * COLS + COLS - 1, (r + 1) * COLS + COLS - 1); }
    for (let j = 0; j + 1 < COLS; j++) seam((ROWS - 1) * COLS + j + 1, (ROWS - 1) * COLS + j);
    for (let k = 0; k < ties; k++) {
      const h = (j: number) => { const f = Math.sin(seed * 3.1 + k * 12.7 + j * 78.2) * 43758.5453; return f - Math.floor(f); };
      const u = -0.8 + 1.6 * (k + h(0)) / ties, v = 0.12 + 0.42 * h(1);
      this.ties.push({ node: Math.min(NODES - 1, Math.round(v * (DOWN - 1)) * ACROSS + clamp(Math.round((u + 1) * 1.5), 0, ACROSS - 1)), u, into: v * long * 0.85, deep: thick * 0.6 + 0.004 * h(2), thick: 0.0007 + 0.0012 * h(3), length: 0, whole: h(4) > 0.12, back: 1 });
      for (let r = 0; r < TIE_ROWS; r++) for (let j = 0; j < 3; j++) {
        const o = n * 2 + (k * TIE_ROWS + r) * 3 + j;
        flesh.set([Stuff.strand, r / (TIE_ROWS - 1), j / 3, seed], o * 4);
        restAt.set([k * 0.03 + seed, r * 0.01, j * 0.004], o * 3);
        if (r) { const a = o - 3, b = n * 2 + (k * TIE_ROWS + r - 1) * 3 + (j + 1) % 3; index.push(a, b, o, b, b + 3, o); }
      }
    }
    const g = new THREE.BufferGeometry(), live = (size: number) => new THREE.BufferAttribute(new Float32Array(count * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', live(3));
    g.setAttribute('normal', live(3));
    g.setAttribute('aFlesh', new THREE.BufferAttribute(flesh, 4));
    g.setAttribute('aTint', new THREE.BufferAttribute(tint, 4));
    g.setAttribute('aRest', new THREE.BufferAttribute(restAt, 3));
    const paint = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) paint.set([tone.uvx + 0.0007 * (i % COLS), tone.uvy + 0.0005 * (Math.floor(i / COLS) % ROWS), tone.atlas], i * 3);
    g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 3));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(index), 1));
    g.boundingSphere = new THREE.Sphere(this.centre, 0.3);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'flesh-flap';
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.matrixAutoUpdate = false;
    if (corners?.length && host.skinMaterial) {
      this.corners = corners;
      this.frontLay = new Lay(corners.length);
      const f = new THREE.BufferGeometry(), nf = corners.length, colour = new Uint8Array(nf * 4), mat = new Uint8Array(nf * 4), uv = new Float32Array(nf * 2);
      corners.forEach((k, i) => {
        this.frontLay!.set(i, k.u, k.v);
        // Soaked in from every torn side.
        const rim = Math.max(Math.abs(k.u) / Math.max(0.1, this.outline(k.v)), k.v, 1 - k.v * 5), wet = clamp(0.35 + 0.75 * rim * rim + 0.25 * Math.sin(k.u * 9 + k.v * 13 + seed), 0, 0.97);
        for (let j = 0; j < 3; j++) colour[i * 4 + j] = Math.round(clamp(k.colour[j]! * mix(1, j ? 0.17 : 0.78, wet) + (j ? 0 : 0.10 * wet), 0, 1) * 255);
        colour[i * 4 + 3] = Math.round(k.colour[3]! * 255);
        for (let j = 0; j < 3; j++) mat[i * 4 + j] = Math.round(clamp(k.mat[j]! * (j ? 1 - wet : 1 - 0.45 * wet), 0, 1) * 255);
        const code = Math.round(k.mat[3]! * 255);
        mat[i * 4 + 3] = code >= 4 ? 252 + (code & 3) : code;
        uv.set([k.uvx, k.uvy], i * 2);
      });
      const move = (size: number) => new THREE.BufferAttribute(new Float32Array(nf * size), size).setUsage(THREE.DynamicDrawUsage);
      f.setAttribute('position', move(3));
      f.setAttribute('normal', move(3));
      f.setAttribute('aSkinQuat', move(4));
      f.setAttribute('aColor', new THREE.BufferAttribute(colour, 4, true));
      f.setAttribute('aMat', new THREE.BufferAttribute(mat, 4, true));
      f.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      f.boundingSphere = g.boundingSphere;
      this.front = new THREE.Mesh(f, host.skinMaterial);
      this.front.name = 'flesh-flap-skin';
      this.front.receiveShadow = true;
      this.front.matrixAutoUpdate = false;
    }
    this.place(true);
  }

  /** How wide it is at `v`, 0..1: broad at the root, torn narrower, never straight. */
  outline(v: number): number {
    return clamp((1 - 0.38 * v ** 1.6) * (1 + 0.10 * Math.sin(v * 7.7 + this.seed) + 0.06 * Math.sin(v * 17.3 + this.seed * 3)), 0.3, 1.05);
  }
  private tipAt(u: number): number {
    return clamp(1 - 0.5 * Math.abs(u) ** 2.4 + 0.16 * Math.sin(u * 4.3 + this.seed), 0.35, 1.08);
  }

  get holds(): number {
    let n = 0;
    for (const r of this.roots) if (r.held) n++;
    return n;
  }

  /** The edge where it is now: each root point through the bones it moves with, and the edge's own three ways there. */
  private readonly rootAt = Array.from({ length: ACROSS }, () => new V());
  private readonly into = new V(); private readonly out = new V(); private readonly side = new V();
  private frame(): boolean {
    const { mesh, bones } = this.host, inv = mesh?.skeleton?.boneInverses;
    if (!inv || !mesh!.parent) return false;
    const carry = (p: CutPoint, x: number, y: number, z: number, w: number, target: THREE.Vector3) => {
      target.set(0, 0, 0);
      for (let k = 0; k < 4; k++) {
        const f = p.weights[k]!, bone = bones[p.bones[k]!];
        if (f <= 0.001 || !bone) continue;
        s.set(x, y, z);
        m.multiplyMatrices(bone.matrixWorld, inv[p.bones[k]!]!);
        if (w) s.applyMatrix4(m); else s.transformDirection(m);
        target.addScaledVector(s, f);
      }
    };
    for (let j = 0; j < ACROSS; j++) { const p = this.roots[j]!.p; carry(p, p.x, p.y, p.z, 1, this.rootAt[j]!); }
    this.into.set(0, 0, 0); this.out.set(0, 0, 0);
    for (const j of [0, ACROSS - 1]) {
      const p = this.roots[j]!.p;
      carry(p, p.tx, p.ty, p.tz, 0, a); this.into.add(a);
      carry(p, p.nx, p.ny, p.nz, 0, a); this.out.add(a);
    }
    this.side.subVectors(this.rootAt[ACROSS - 1]!, this.rootAt[0]!).normalize();
    this.into.addScaledVector(this.side, -this.into.dot(this.side)).normalize();
    this.out.addScaledVector(this.side, -this.out.dot(this.side)).addScaledVector(this.into, -this.out.dot(this.into)).normalize();
    return Number.isFinite(this.out.x) && this.out.lengthSq() > 0.5;
  }

  /** Puts every point where it was before it tore (`flat`), lying over the hole. */
  private place(flat: boolean): void {
    if (!this.frame()) return;
    for (let i = 0; i < NODES; i++) {
      const r = Math.floor(i / ACROSS), j = i % ACROSS, o = i * 3, t = flat ? r / (DOWN - 1) * this.long : this.pose[o + 1]!;
      a.copy(this.rootAt[j]!).addScaledVector(this.into, t).addScaledVector(this.out, flat ? 0.003 * r : this.pose[o + 2]!);
      this.p[o] = this.was[o] = a.x; this.p[o + 1] = this.was[o + 1] = a.y; this.p[o + 2] = this.was[o + 2] = a.z;
    }
    this.last.copy(this.rootAt[1]!);
    this.lastReady = true;
  }

  /** Thrown open by what tore it: out of the body and back along the edge. */
  burst(power: number, along?: THREE.Vector3): void {
    for (let i = ACROSS; i < NODES; i++) {
      const t = Math.floor(i / ACROSS) / (DOWN - 1), o = i * 3;
      a.copy(this.out).multiplyScalar(power * (1 - 0.3 * t)).addScaledVector(this.into, -power * 0.75 * t);
      if (along) a.addScaledVector(along, -power * 0.2 * t);
      this.v[o] += a.x * t; this.v[o + 1] += a.y * t; this.v[o + 2] += a.z * t;
    }
    this.wake();
  }

  wake(): void {
    this.still = this.calm = 0;
    if (!this.asleep) return;
    this.asleep = false;
    this.restAt = 0;
    if (!this.free) {
      const bone = this.host.bones[this.bone];
      if (bone) {
        m.copy(bone.matrixWorld).multiply(this.sleepMatrix);
        for (let i = 0; i < NODES * 3; i += 3) {
          a.set(this.p[i]!, this.p[i + 1]!, this.p[i + 2]!).applyMatrix4(m);
          this.p[i] = this.was[i] = a.x; this.p[i + 1] = this.was[i + 1] = a.y; this.p[i + 2] = this.was[i + 2] = a.z;
        }
      }
    }
    this.v.fill(0);
    this.lastReady = false;
    this.mesh.matrix.identity(); this.mesh.matrixWorldNeedsUpdate = true;
    if (this.front) { this.front.matrix.identity(); this.front.matrixWorldNeedsUpdate = true; }
  }

  /** A hit near it: knocked away, and torn at the root if it was hard enough. Answers whether it came off. */
  strike(point: THREE.Vector3, dir: THREE.Vector3, load: number, reach: number): boolean {
    this.wake();
    let near = 0;
    for (let i = ACROSS; i < NODES; i++) {
      const o = i * 3, l = Math.hypot(this.p[o]! - point.x, this.p[o + 1]! - point.y, this.p[o + 2]! - point.z), f = Math.max(0, 1 - l / reach);
      if (!f) continue;
      near = Math.max(near, f);
      const k = f * load * 2.1;
      this.v[o] += dir.x * k; this.v[o + 1] += dir.y * k + k * 0.15; this.v[o + 2] += dir.z * k;
    }
    if (!near) return false;
    for (const [j, r] of this.roots.entries()) {
      if (!r.held) continue;
      r.worn += near * load * (0.75 + 0.5 * Math.abs(Math.sin(this.seed * 7 + j * 2.3)));
      if (r.worn > KIND[this.kind].strength) r.held = false;
    }
    if (!this.free && !this.holds) this.letGo();
    return this.free;
  }

  /** Everything on it given one speed. */
  throwBy(velocity: THREE.Vector3): void {
    for (let i = 0; i < NODES * 3; i += 3) { this.v[i] += velocity.x; this.v[i + 1] += velocity.y; this.v[i + 2] += velocity.z; }
  }

  letGo(): void {
    this.wake();
    for (const r of this.roots) r.held = false;
    this.free = true;
    this.age = 0;
  }

  /** A later hit has taken the edge some of it hung from. */
  recheck(fit: FleshFit): void {
    const layer = KIND[this.kind].layer as 0 | 1 | 2 | 3;
    let changed = false;
    for (const r of this.roots) {
      if (!r.held || !(fit.field.edge(r.p.x, r.p.y, r.p.z, r.p.region, layer) < -0.011)) continue;
      r.held = false;
      changed = true;
    }
    if (changed) { this.wake(); if (!this.holds) this.letGo(); }
  }

  /** Out of the way of his arms and legs, which move against it. The trunk it hangs on is its own edge's business. */
  private besideLimbs(): void {
    const { rig, bones } = this.host, p = this.p;
    if (!rig) return;
    for (const i of LIMBS) {
      const hit = rig.bones[i]?.hit, bone = bones[i];
      if (!hit || !bone || i === this.bone || bone.scale.x < 0.01) continue;
      c.set(hit.from[0]!, hit.from[1]!, hit.from[2]!).applyMatrix4(bone.matrixWorld);
      d.set(hit.to[0]!, hit.to[1]!, hit.to[2]!).applyMatrix4(bone.matrixWorld);
      const r = hit.radius * 0.82 + this.thick * 0.5, reach = r + Math.max(this.long, this.wide) + c.distanceTo(d) * 0.5;
      if (a.addVectors(c, d).multiplyScalar(0.5).distanceToSquared(this.centre) > reach * reach) continue;
      e.subVectors(d, c);
      const span = Math.max(1e-6, e.lengthSq());
      for (let k = ACROSS; k < NODES; k++) {
        const o = k * 3;
        a.set(p[o]!, p[o + 1]!, p[o + 2]!);
        const t = clamp(b.subVectors(a, c).dot(e) / span, 0, 1);
        b.copy(c).addScaledVector(e, t).sub(a).negate();
        const l = b.length();
        // One that starts inside a limb was never in front of it.
        if (l >= r || l < r * 0.35) continue;
        b.multiplyScalar((r - l) / l);
        p[o] += b.x; p[o + 1] += b.y; p[o + 2] += b.z;
      }
    }
  }

  /** One frame. `probe` may look for the floor. */
  step(ctx: Ctx, dt: number, probe: boolean): void {
    this.age += dt;
    const k = KIND[this.kind], { p, was, v } = this;
    if (!this.free && !this.frame()) return;
    if (!this.free) {
      if (this.lastReady) {
        // Stood somewhere else in one frame: it goes with him. An ordinary step is the lag the eye wants.
        a.subVectors(this.rootAt[1]!, this.last);
        if (a.lengthSq() > 0.45 ** 2) for (let i = 0; i < NODES * 3; i += 3) { p[i] += a.x; p[i + 1] += a.y; p[i + 2] += a.z; }
      }
      const moved = a.length() / Math.max(dt, 0.004);
      if (this.lastReady && moved > 0.4) this.calm = 0;
      this.drift = this.lastReady ? moved : 0;
      this.last.copy(this.rootAt[1]!);
      this.lastReady = true;
    }
    if (probe && (this.probe -= dt) <= 0) {
      this.probe = this.free ? 0.05 : 0.22;
      a.copy(this.centre); a.y += 0.2;
      this.floor = ctx.physics?.raycastInto?.(a, down, 1.6, CG.World, floorHit) && floorHit.normal.y > 0.4 ? floorHit.point.y : -Infinity;
    }
    // The longer since anything moved it, the deader it hangs.
    const calm = 1 + 5 * smooth(0.7, 2.4, this.calm += dt);
    const steps = clamp(Math.ceil(dt * 120), 1, 5), h = Math.min(dt, 0.05) / steps, open = smooth(0, 0.16, this.age), clear = this.thick * 0.55;
    let fastest = 0;
    for (let n = 0; n < steps; n++) {
      const damp = Math.exp(-k.damp * calm * h);
      for (let i = 0; i < NODES; i++) {
        const o = i * 3, r = Math.floor(i / ACROSS), j = i % ACROSS;
        was[o] = p[o]!; was[o + 1] = p[o + 1]!; was[o + 2] = p[o + 2]!;
        if (!this.free && r === 0 && this.roots[j]!.held) { p[o] = this.rootAt[j]!.x; p[o + 1] = this.rootAt[j]!.y; p[o + 2] = this.rootAt[j]!.z; continue; }
        v[o + 1] -= 9.81 * h;
        if (!this.free) {
          const t = r / (DOWN - 1), hold = k.hold * mix(1, k.tip, t ** 0.7) * open * (this.roots[j]!.held ? 1 : 0.35);
          a.copy(this.rootAt[j]!).addScaledVector(this.into, this.pose[o + 1]!).addScaledVector(this.out, this.pose[o + 2]!);
          v[o] += (a.x - p[o]!) * hold * h; v[o + 1] += (a.y - p[o + 1]!) * hold * h; v[o + 2] += (a.z - p[o + 2]!) * hold * h;
        }
        v[o] *= damp; v[o + 1] *= damp; v[o + 2] *= damp;
        p[o] += v[o]! * h; p[o + 1] += v[o + 1]! * h; p[o + 2] += v[o + 2]! * h;
      }
      for (let pass = 0; pass < 4; pass++) {
        for (let l = 0; l < this.rest.length; l++) {
          const x = this.links[l * 3]!, y = this.links[l * 3 + 1]!, firm = this.links[l * 3 + 2]!, i = x * 3, j = y * 3;
          const dx = p[j]! - p[i]!, dy = p[j + 1]! - p[i + 1]!, dz = p[j + 2]! - p[i + 2]!, l2 = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (l2 < 1e-6) continue;
          const wx = !this.free && x < ACROSS && this.roots[x]!.held ? 0 : 1, wy = !this.free && y < ACROSS && this.roots[y]!.held ? 0 : 1;
          if (!(wx + wy)) continue;
          // Flesh gives a little before it pulls; it never shortens into itself.
          const rest = this.rest[l]!, stretch = firm < 1 ? firm : l2 > rest ? 0.86 : 0.7, f = (l2 - rest) / l2 * stretch / (wx + wy);
          p[i] += dx * f * wx; p[i + 1] += dy * f * wx; p[i + 2] += dz * f * wx;
          p[j] -= dx * f * wy; p[j + 1] -= dy * f * wy; p[j + 2] -= dz * f * wy;
        }
        for (let i = 0; i < NODES; i++) {
          const o = i * 3, r = Math.floor(i / ACROSS), j = i % ACROSS;
          if (!this.free && r) {
            // It lies on him, not in him: outside the hole over his own surface, over the hole not down in it.
            const q = this.rootAt[j]!, dx = p[o]! - q.x, dy = p[o + 1]! - q.y, dz = p[o + 2]! - q.z;
            const out = dx * this.out.x + dy * this.out.y + dz * this.out.z, into = dx * this.into.x + dy * this.into.y + dz * this.into.z;
            const low = into < 0 ? clear + into * 0.16 : clear * 0.3 - Math.min(0.03, into * 0.35), push = low - out;
            if (push > 0) { p[o] += this.out.x * push; p[o + 1] += this.out.y * push; p[o + 2] += this.out.z * push; }
          }
          if (p[o + 1]! < this.floor + clear) {
            p[o + 1] = this.floor + clear;
            p[o] = mix(p[o]!, was[o]!, 0.55); p[o + 2] = mix(p[o + 2]!, was[o + 2]!, 0.55);
          }
        }
      }
      if (n === steps - 1) this.besideLimbs();
      for (let i = 0; i < NODES * 3; i++) v[i] = clamp((p[i]! - was[i]!) / h, -9, 9);
    }
    for (let i = 0; i < NODES * 3; i += 3) fastest = Math.max(fastest, v[i]! ** 2 + v[i + 1]! ** 2 + v[i + 2]! ** 2);
    // It keeps some of the way it has come to lie.
    if (!this.free && this.age > 0.3 && k.yield) for (let i = ACROSS; i < NODES; i++) {
      const o = i * 3, j = i % ACROSS, keep = 1 - Math.exp(-k.yield * dt * 1.4);
      a.set(p[o]!, p[o + 1]!, p[o + 2]!).sub(this.rootAt[j]!);
      this.pose[o + 1] += (a.dot(this.into) - this.pose[o + 1]!) * keep;
      this.pose[o + 2] += (a.dot(this.out) - this.pose[o + 2]!) * keep;
    }
    this.still = Math.sqrt(fastest) < 0.055 + this.drift * 1.3 && this.drift < 0.3 ? this.still + dt : 0;
    if (this.still > FlapTuning.settle && this.age > 0.9) this.sleep();
  }

  sleep(): void {
    this.asleep = true;
    this.sync();
    if (this.free) return;
    const bone = this.host.bones[this.bone];
    if (bone) this.sleepMatrix.copy(bone.matrixWorld).invert();
  }

  /** Settled on a body that moves again: it rides its bone, and wakes if he moves with any force. */
  ride(dt: number, may: boolean): void {
    this.age += dt;
    if (this.free) return;
    const bone = this.host.bones[this.bone];
    if (!bone || !this.frame()) return;
    a.subVectors(this.rootAt[1]!, this.last);
    this.last.copy(this.rootAt[1]!);
    if (may && a.lengthSq() > (0.4 * Math.max(dt, 0.004)) ** 2) { this.wake(); return; }
    m.copy(bone.matrixWorld).multiply(this.sleepMatrix);
    this.mesh.matrix.copy(m); this.mesh.matrixWorldNeedsUpdate = true;
    if (this.front) { this.front.matrix.copy(m); this.front.matrixWorldNeedsUpdate = true; }
  }

  /** Draws it where its points are. */
  sync(): void {
    const n = COLS * ROWS, g = this.mesh.geometry, pos = g.attributes.position!, arr = pos.array as Float32Array;
    this.centre.set(0, 0, 0);
    for (let i = 0; i < NODES * 3; i += 3) this.centre.add(a.set(this.p[i]!, this.p[i + 1]!, this.p[i + 2]!));
    this.centre.multiplyScalar(1 / NODES);
    for (let i = 0; i < n; i++) {
      this.lay.read(i, this.p, a, b);
      const tuck = this.half[i]!;
      // The root runs on under the edge it hangs from.
      if (tuck < 0 && !this.free) a.addScaledVector(this.into, tuck * this.long).addScaledVector(this.out, tuck * this.long * 0.5 - this.thick * 0.35);
      const up = this.profile[i * 2]! * this.thick, low = this.profile[i * 2 + 1]! * this.thick, j = i * 3, l = (i + n) * 3;
      arr[j] = a.x + b.x * up; arr[j + 1] = a.y + b.y * up; arr[j + 2] = a.z + b.z * up;
      arr[l] = a.x - b.x * low; arr[l + 1] = a.y - b.y * low; arr[l + 2] = a.z - b.z * low;
    }
    this.drawTies(arr);
    patchNormals(arr, g.index!.array as Uint16Array, g.attributes.normal!.array as Float32Array);
    pos.needsUpdate = g.attributes.normal!.needsUpdate = true;
    g.boundingSphere!.radius = Math.max(this.wide, this.long) + 0.05;
    if (!this.front) return;
    const f = this.front.geometry, fp = f.attributes.position!.array as Float32Array, fn = f.attributes.normal!.array as Float32Array, fq = f.attributes.aSkinQuat!.array as Float32Array;
    // Every triangle's own bind normal is turned with the sheet, so kit keeps its folds.
    this.lay.read(6 * COLS + 4, this.p, a, c);
    for (let i = 0; i < this.corners.length; i++) {
      const k = this.corners[i]!;
      this.frontLay!.read(i, this.p, a, b);
      const lift = this.thick * 0.5 * Math.sqrt(Math.max(0.05, 1 - Math.abs(k.u) ** 6)) * (1 - 0.32 * smooth(0.3, 1, k.v)) + 0.0007 + clamp(k.h, -0.003, 0.012) * 0.6;
      fp[i * 3] = a.x + b.x * lift; fp[i * 3 + 1] = a.y + b.y * lift; fp[i * 3 + 2] = a.z + b.z * lift;
      fn[i * 3] = b.x; fn[i * 3 + 1] = b.y; fn[i * 3 + 2] = b.z;
      if (k.mat[3]! * 255 >= 3.5) {
        q.setFromUnitVectors(e.set(k.nx, k.ny, k.nz).normalize(), b);
        fq[i * 4] = q.x; fq[i * 4 + 1] = q.y; fq[i * 4 + 2] = q.z; fq[i * 4 + 3] = q.w;
        fn[i * 3] = e.x; fn[i * 3 + 1] = e.y; fn[i * 3 + 2] = e.z;
      } else fq[i * 4 + 3] = 1;
    }
    f.attributes.position!.needsUpdate = f.attributes.normal!.needsUpdate = f.attributes.aSkinQuat!.needsUpdate = true;
  }

  /** The fibres between it and the bed it came off. One that is pulled too far parts in the middle and shrinks back to both ends. */
  private drawTies(arr: Float32Array): void {
    const first = COLS * ROWS * 2;
    for (let k = 0; k < this.ties.length; k++) {
      const t = this.ties[k]!, o = (first + k * TIE_ROWS * 3) * 3;
      if (this.free) { t.whole = false; t.back = 0; }
      const f = clamp((t.u + 1) * 1.5, 0, ACROSS - 1), j = Math.min(ACROSS - 2, Math.floor(f));
      a.lerpVectors(this.rootAt[j]!, this.rootAt[j + 1]!, f - j).addScaledVector(this.into, t.into).addScaledVector(this.out, -t.deep);
      b.set(this.p[t.node * 3]!, this.p[t.node * 3 + 1]!, this.p[t.node * 3 + 2]!);
      const length = a.distanceTo(b);
      if (!t.length) t.length = Math.max(0.012, length);
      if (length > t.length * TIE_SNAP + 0.012) t.whole = false;
      if (!t.whole) t.back = Math.max(0.0, t.back - 0.12);
      const reach = t.whole ? 1 : 0.3 * t.back, thin = t.thick * Math.min(1, Math.sqrt(t.length / Math.max(length, 1e-3))) * (t.whole ? 1 : t.back);
      c.subVectors(b, a);
      d.copy(this.side).cross(c).normalize(); e.crossVectors(c, d).normalize();
      for (let r = 0; r < TIE_ROWS; r++) {
        const u = r / (TIE_ROWS - 1), w = u * reach, sag = 4 * w * (1 - w) * Math.max(0, t.length * 1.25 - length) * 0.4, wide = thin * (1.5 - 2.2 * u * (1 - u)) * (t.whole || u < 1 ? 1 : 0);
        for (let i = 0; i < 3; i++) {
          const g = i * 2.0944, q = o + (r * 3 + i) * 3;
          arr[q] = a.x + c.x * w + (d.x * Math.cos(g) + e.x * Math.sin(g)) * wide;
          arr[q + 1] = a.y + c.y * w + (d.y * Math.cos(g) + e.y * Math.sin(g)) * wide - sag;
          arr[q + 2] = a.z + c.z * w + (d.z * Math.cos(g) + e.z * Math.sin(g)) * wide;
        }
      }
    }
  }

  dispose(): void {
    this.mesh.removeFromParent(); this.mesh.geometry.dispose();
    this.front?.removeFromParent(); this.front?.geometry.dispose();
  }
}

const ids = mulberry32(0x77e1d);

/** Every flap there is. Cut when an edge is (re)built, solved while it moves, carried while it does not. */
export class FlapField {
  readonly flaps: Flap[] = [];
  /** How much edge each body has already had flaps from, by layer, for one life of it. */
  private spent = new WeakMap<object, { epoch: number; length: number[]; last: number }>();
  private cursor = 0;

  constructor(private readonly ctx: Ctx) {}

  private get level(): number {
    const r = this.ctx.render;
    const at = r?.qualityLevel ?? 0;
    return !Gore13.flaps ? 0 : r?.dynamicResolution?.starved ? Math.min(1, at) : at;
  }

  /** One of each at load, wherever he is, so that the first real one compiles nothing. */
  warm(host: FlapHost): void {
    const source = host.fleshSource;
    if (!Gore13.flaps || !source || !host.mesh) return;
    const rnd = mulberry32(5), tris = gather(source.skin, host.flesh.field);
    for (const name of ['skin', 'cloth', 'muscle'] as const) {
      const loop = host.flesh.loops.filter(l => l.layer === KIND[name].layer).sort((x, y) => y.loop.length - x.loop.length)[0]?.loop;
      const flap = loop && this.cut(host, loop, loop.points.length >> 1, name, tris, source, source.material, rnd);
      if (!flap) continue;
      flap.mesh.frustumCulled = false;
      if (flap.front) flap.front.frustumCulled = false;
      this.flaps.push(flap);
    }
  }

  /** `host`'s edges are new: what hung from edge that has gone lets go, and long new edge is given flaps. */
  opened(host: FlapHost): void {
    for (const f of this.flaps) if (f.host === host && !f.free && !f.parked && f.epoch === (host.epoch ?? 0)) f.recheck(host.flesh);
    const max = FlapTuning.most[clamp(this.level, 0, 3)]!, source = host.fleshSource, material = source?.material;
    if (!max || !material || !source || !host.mesh?.parent || !host.flesh.loops.length || (host.burn ?? 0) > 0.45) return;
    const eye = this.ctx.render.camera.position;
    if (host.root.position.distanceToSquared(eye) > FlapTuning.cutWithin ** 2) return;
    const epoch = host.epoch ?? 0;
    let spent = this.spent.get(host);
    if (!spent || spent.epoch !== epoch) this.spent.set(host, spent = { epoch, length: [0, 0, 0, 0], last: 0 });
    let own = 0;
    for (const f of this.flaps) if (f.host === host && f.epoch === epoch && !f.free) own++;
    const rnd = mulberry32(Math.round(Math.abs(host.flesh.field.sites[0]!.ph) * 977) + host.flesh.version * 131);
    host.root.updateMatrixWorld(true);
    let tris: number[] | undefined;
    // At most three on one hit: the ones that show. More of the edge may still give others on the next.
    let cuts = 4;
    for (const name of ['skin', 'cloth', 'muscle', 'rib'] as const) {
      const kind = KIND[name], ribs = source.ribs;
      if (name === 'rib' && !ribs) continue;
      const loops = host.flesh.loops.filter(l => l.layer === kind.layer && l.loop.length > (name === 'muscle' ? 0.2 : name === 'rib' ? 0.1 : 0.13)).sort((x, y) => y.loop.length - x.loop.length);
      let length = 0;
      for (const l of loops) length += l.loop.length;
      const fresh = length - spent.length[kind.layer]!;
      if (fresh < 0.09) continue;
      spent.length[kind.layer] = length;
      let want = Math.min(name === 'skin' ? 2 : 1, cuts, Math.floor(fresh / (name === 'skin' ? 0.17 : name === 'cloth' ? 0.2 : name === 'rib' ? 0.16 : 0.3) + rnd() * 0.6));
      for (const { loop } of loops) {
        while (want > 0 && own < FlapTuning.perBody) {
          const at = this.choose(host, loop, name, rnd, name === 'rib' ? ribs : undefined);
          if (at < 0) break;
          tris ??= gather(source.skin, host.flesh.field);
          // What it is made of there decides how it hangs.
          const made = name !== 'cloth' ? name : loop.points[at]!.kind === 2 ? 'plate' : loop.points[at]!.kind === 3 ? 'rubber' : 'cloth';
          const flap = this.cut(host, loop, at, made, tris, source, material, rnd);
          want--; cuts--;
          if (!flap) continue;
          while (this.flaps.length >= max) this.remove(this.weakest(eye));
          this.flaps.push(flap);
          own++;
        }
        if (!want) break;
      }
    }
  }

  /** A stretch of edge with room for a flap: the lower side first, where it falls open, and never on top of another. */
  private choose(host: FlapHost, loop: CutLoop, name: KindName, rnd: () => number, band?: readonly [number, number]): number {
    const p = loop.points, n = p.length, inv = host.mesh!.skeleton.boneInverses;
    let best = -1, top = -Infinity;
    for (let i = 0; i < n; i += Math.max(1, Math.floor(n / 28))) {
      const q = p[i]!;
      if (band && (q.y < band[0] || q.y > band[1])) continue;
      let close = false;
      for (const f of this.flaps) if (f.host === host && f.epoch === (host.epoch ?? 0) && f.kind === name && !f.free) {
        const r = f.roots[1]!.p;
        if (Math.hypot(r.x - q.x, r.y - q.y, r.z - q.z) < f.wide * 0.95 + 0.015) { close = true; break; }
      }
      if (close) continue;
      const bone = host.bones[q.bones[0]];
      if (!bone) continue;
      m.multiplyMatrices(bone.matrixWorld, inv[q.bones[0]]!);
      const up = a.set(q.tx, q.ty, q.tz).transformDirection(m).y, score = up * 0.75 + rnd() * 1.1;
      if (score > top) { top = score; best = i; }
    }
    return best;
  }

  private cut(host: FlapHost, loop: CutLoop, at: number, name: KindName, tris: readonly number[], source: NonNullable<FlapHost['fleshSource']>, material: THREE.Material, rnd: () => number): Flap | null {
    const k = KIND[name], p = loop.points, n = p.length, mid = p[at]!, field = host.flesh.field, fabric = k.layer === Layer.cloth;
    const wide = Math.min(mix(k.wide[0], k.wide[1], rnd()), loop.length * 0.3);
    if (wide < (name === 'rib' ? 0.008 : 0.022)) return null;
    // Four places along the edge, by the length of it between them.
    const roots: Root[] = [];
    for (let j = 0; j < ACROSS; j++) {
      const off = (j / (ACROSS - 1) - 0.5) * wide;
      let i = at, run = 0;
      while (run < Math.abs(off)) {
        const next = loop.closed ? (i + (off < 0 ? n - 1 : 1)) % n : clamp(i + (off < 0 ? -1 : 1), 0, n - 1);
        if (next === i) break;
        run += Math.hypot(p[next]!.x - p[i]!.x, p[next]!.y - p[i]!.y, p[next]!.z - p[i]!.z);
        i = next;
      }
      roots.push({ p: p[i]!, held: true, worn: 0 });
    }
    // Across, then into the hole, then out of him: that way round, or its skin would be on the inside.
    const [r0, r3] = [roots[0]!.p, roots[ACROSS - 1]!.p], ux = r3.x - r0.x, uy = r3.y - r0.y, uz = r3.z - r0.z;
    if ((uy * mid.tz - uz * mid.ty) * mid.nx + (uz * mid.tx - ux * mid.tz) * mid.ny + (ux * mid.ty - uy * mid.tx) * mid.nz < 0) roots.reverse();
    // How far the hole goes on from here: a flap was once lying in it.
    let room = 0;
    for (let t = 0.01; t < 0.24; t += 0.01) {
      const x = mid.x + mid.tx * t - mid.nx * t * t * 1.2, y = mid.y + mid.ty * t - mid.ny * t * t * 1.2, z = mid.z + mid.tz * t - mid.nz * t * t * 1.2;
      if (field.edge(x, y, z, mid.region, k.layer as 0 | 1 | 2 | 3) > 0) break;
      room = t;
    }
    const long = Math.min(mix(k.long[0], k.long[1], rnd() ** 0.8), Math.max(room * 0.92, fabric ? 0.05 : 0.03));
    if (long < 0.028) return null;
    const span = Math.hypot(roots[ACROSS - 1]!.p.x - roots[0]!.p.x, roots[ACROSS - 1]!.p.y - roots[0]!.p.y, roots[ACROSS - 1]!.p.z - roots[0]!.p.z);
    if (span < (name === 'rib' ? 0.006 : 0.016)) return null;
    // One in five has left its fat on him and comes away as skin alone.
    const lean = name === 'skin' && rnd() < 0.2;
    const seed = rnd() * 40, thick = k.thick * (lean ? 0.5 : 1) * (fabric || name === 'rib' ? 1 : mix(0.8, 1.2, rnd()) * (mid.region > 1 ? 0.8 : 1) * clamp(wide / 0.05, 0.6, 1.1));
    // The surface that lay there, in the flap's own two directions.
    let corners: PatchCorner[] | undefined;
    const centre = [(roots[0]!.p.x + roots[3]!.p.x) / 2, (roots[0]!.p.y + roots[3]!.p.y) / 2, (roots[0]!.p.z + roots[3]!.p.z) / 2] as const;
    const sx = (roots[3]!.p.x - roots[0]!.p.x) / span, sy = (roots[3]!.p.y - roots[0]!.p.y) / span, sz = (roots[3]!.p.z - roots[0]!.p.z) / span;
    if (fabric || (name === 'skin' && mid.kind === 0)) {
      corners = [];
      const shape = (v: number) => clamp((1 - 0.38 * v ** 1.6) * (1 + 0.10 * Math.sin(v * 7.7 + seed) + 0.06 * Math.sin(v * 17.3 + seed * 3)), 0.3, 1.05) * 0.96;
      tracePatch(source.skin, tris, source.hidden, 0.03, [mid.nx, mid.ny, mid.nz], (x, y, z, out) => {
        const dx = x - centre[0], dy = y - centre[1], dz = z - centre[2];
        out[0] = (dx * sx + dy * sy + dz * sz) / (span / 2);
        out[1] = (dx * mid.tx + dy * mid.ty + dz * mid.tz) / long;
        out[2] = dx * mid.nx + dy * mid.ny + dz * mid.nz;
      }, shape, corners);
      // Heights are off a flat sheet; he is round. Only what is finer than that is kept.
      let mean = 0;
      for (const q of corners) mean += q.h / corners.length;
      for (const q of corners) q.h = clamp(q.h - mean, -0.02, 0.02) * 0.25;
      if (corners.length > 1200) corners.length = 1200;
    }
    const random = Math.random;
    try {
      Math.random = ids;
      const flap = new Flap(host, host.epoch ?? 0, name, mid.bones[0], roots, span, long, thick, lean, mix(k.open[0], k.open[1], rnd()), seed, material, corners);
      flap.burst(mix(1.6, 3.4, rnd()) * (name === 'cloth' ? 1.25 : name === 'muscle' ? 0.7 : name === 'rib' ? 0.35 : 1));
      flap.sync();
      this.ctx.render.scene.add(flap.mesh);
      if (flap.front) this.ctx.render.scene.add(flap.front);
      return flap;
    } finally { Math.random = random; }
  }

  /** The one that would be missed least: loose ones on the floor first, then the farthest. */
  private weakest(eye: THREE.Vector3): number {
    let worst = 0, top = -Infinity;
    for (let i = 0; i < this.flaps.length; i++) {
      const f = this.flaps[i]!, score = f.centre.distanceTo(eye) + (f.free ? 6 + f.age : 0) + (f.asleep ? 1 : 0);
      if (score > top) { top = score; worst = i; }
    }
    return worst;
  }

  /** A hit on a body: the flaps in its way are thrown about, and torn off by enough of it. */
  hit(host: object, hit: WoundHit): void {
    if (!this.flaps.length) return;
    const load = Math.min(2.4, hit.radius * 16 + hit.depth * 4 + 0.25), dir = d.copy(hit.travel ?? hit.dir).normalize();
    for (const f of this.flaps) {
      if (f.parked || f.age < 0.06 || (f.host !== host && f.centre.distanceToSquared(hit.point) > 0.25 ** 2)) continue;
      f.strike(hit.point, dir, load, hit.radius + 0.085);
    }
  }

  /** `host` is coming apart or leaving the world: what hung on him falls where he was, thrown from `centre` if there is one. */
  part(host: object, centre?: THREE.Vector3, speed = 0): void {
    for (const f of this.flaps) {
      if (f.host !== host || f.free || f.parked) continue;
      f.letGo();
      if (!centre) continue;
      d.subVectors(f.centre, centre).normalize(); d.y += 0.35;
      f.throwBy(d.multiplyScalar(speed));
    }
  }

  /** A body going into the far batch: its flaps stay lying there. Given back to `unpark` when he is stood up. */
  park(host: object): Flap[] {
    const out: Flap[] = [];
    for (const f of this.flaps) if (f.host === host && !f.free) { if (!f.asleep) f.sleep(); f.parked = true; out.push(f); }
    return out;
  }

  unpark(list: readonly Flap[], host: FlapHost): void {
    for (const f of list) if (f.parked && this.flaps.includes(f)) { f.parked = false; f.host = host; f.epoch = host.epoch ?? 0; }
  }

  drop(list: readonly Flap[]): void {
    for (const f of list) { const i = this.flaps.indexOf(f); if (i >= 0 && f.parked) this.remove(i); }
  }

  blast(centre: THREE.Vector3, radius: number, strength: number): void {
    for (const f of this.flaps) {
      const l = f.centre.distanceTo(centre);
      if (f.parked || l > radius) continue;
      d.subVectors(f.centre, centre).normalize();
      f.strike(centre, d, Math.min(3, Math.sqrt(strength) * 0.22) * (1 - l / radius), radius);
    }
  }

  update(dt: number): void {
    if (!this.flaps.length || !(dt > 0)) return;
    const level = clamp(this.level, 0, 3), eye = this.ctx.render.camera.position;
    let live: number = FlapTuning.live[level]!;
    const n = this.flaps.length;
    this.cursor = (this.cursor + 1) % n;
    for (let i = n - 1; i >= 0; i--) {
      const f = this.flaps[i]!, away = f.centre.distanceToSquared(eye);
      if (f.parked) { f.mesh.visible = away < FlapTuning.drawWithin ** 2; if (f.front) f.front.visible = f.mesh.visible; continue; }
      const gone = !f.free && (f.host.epoch ?? 0) !== f.epoch;
      if (gone || !level || (f.free && (f.age > 45 || (f.age > 6 && away > 12 ** 2)))) { this.remove(i); continue; }
      const shown = away < FlapTuning.drawWithin ** 2 && (f.free || (!!f.host.mesh?.visible && !!f.host.root.parent && f.host.root.visible && f.host.bones[f.bone]!.scale.x > 0.01));
      f.mesh.visible = shown;
      if (f.front) f.front.visible = shown;
      if (!shown) {
        // The limb it hung on has been cut away: it drops.
        if (!f.free && f.host.root.parent && f.host.bones[f.bone]!.scale.x <= 0.01) f.letGo();
        else if (!f.asleep) f.still = FlapTuning.settle;
        continue;
      }
      // Past the number that can be solved, or far enough off, it goes with him as it lies.
      const spare = live > 0 && away < 11 ** 2;
      if (f.asleep) { f.ride(dt, spare); if (f.asleep) continue; }
      if (!spare && f.age > 0.05) { f.sleep(); continue; }
      live--;
      f.step(this.ctx, dt, i === this.cursor || f.free || f.age < 0.03);
      if (!f.asleep) f.sync();
    }
  }

  /** How many there are, and how many are being solved. */
  get stats(): { count: number; live: number; free: number } {
    let live = 0, free = 0;
    for (const f of this.flaps) { if (!f.asleep) live++; if (f.free) free++; }
    return { count: this.flaps.length, live, free };
  }

  private remove(i: number): void {
    this.flaps[i]!.dispose();
    this.flaps.splice(i, 1);
  }

  clear(): void {
    while (this.flaps.length) this.remove(this.flaps.length - 1);
    this.spent = new WeakMap();
  }
}
