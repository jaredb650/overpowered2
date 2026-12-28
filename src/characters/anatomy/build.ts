/**
 * What is inside a person, built in code at load and fitted to the baked skin, so one description serves a Leaper and
 * a Brute. It rides the same skeleton as the skin. It is seen wherever the skin is open: through a wound, in a limb
 * stripped to the bone, and all over a body whose skin has burnt off (gore overhaul 2, stage 1), so it is built to be
 * looked at: bones with real ends, muscle with bellies and tendons, a skull with sockets, a jaw and teeth, hands, feet.
 *
 * One geometry and one draw for the lot, in two levels of detail (`detail` 1 for the nearest, 0.5 for the next):
 *  - flesh: muscle round the bones. The trunk is lofted through the skin's own cross-sections; each limb segment is a
 *    sleeve with its muscle's form; the face and scalp are a thin layer over the skull. It is cut away everywhere but
 *    where the skin is open, so it does not have to fit: it can stand proud of the skin in places and nothing shows. A
 *    copy of the skin pulled in along its normals fits better but does not work: thin gear turns inside out and comes
 *    through the far side.
 *  - rib cage, spine, pelvis, skull with its jaw and teeth, long bones, the bones of the hands and feet.
 *  - organs, eyes, and bowel.
 *  - bone ends that stay collapsed until their joint breaks.
 *
 * Every vertex also carries where it goes when its flesh is drawn in to the bone (`aIn`: the taper at the end of a
 * stripped band, and the shrink of charred muscle), and which way its fibres run and how thin the flesh is there
 * (`aFibre`: thin flesh burns away to the bone first). The surface is anatomy/interior.ts.
 */
import { Organ } from './organId';
import type { RibSource } from './organRibs';
import * as THREE from 'three';
import { GAPE, TEETH } from './teeth';
import { mulberry32 } from '../../core/math';
import type { FaceFit } from '../../core/contracts';
import type { LoadedModel } from '../model';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import { Gore13 } from '../../core/gore13';
import { WEB_SUB } from './flesh/fieldGlsl';
import { fitVolumes, type VolumeShape } from './volumeShape';
import { HumanoidBone as B, type RigDef } from '../rig';

export const Part = { muscle: 1, bone: 2, organ: 3, gut: 4, shard: 5, tooth: 6, tear: 7 } as const;
export { Organ };
/** Subcodes in aTint. The eyes and jaw share the per-body missing-organ mask. */
export const FacePart = { leftEye: 7, rightEye: 8, jaw: 9, lining: 10, gape: 11 } as const;
export type OrganName = keyof typeof Organ;

/** Inside the skin, measured at the widest gear, with room left for what is on top of the ribs. */
const CAGE_FIT = Gore13.solid ? 0.765 : 0.8;
/** The inner body against that same measure. */
const FLESH_FIT = 0.9;

type V3 = readonly [number, number, number];
type Rgb = readonly [number, number, number];
/** Up to two bones and the weight of the second. */
type Bind = readonly [number, number, number];

const BONE_RGB: Rgb = [0.66, 0.59, 0.45];
const SOCKET_RGB: Rgb = [0.07, 0.035, 0.03];
const TOOTH_RGB: Rgb = [0.78, 0.74, 0.62];
const RED_MEAT: Rgb = [0.3, 0.05, 0.045];
const LUNG: Rgb = [0.33, 0.1, 0.1];
const HEART: Rgb = [0.2, 0.02, 0.03];
const LIVER: Rgb = [0.11, 0.018, 0.016];
const STOMACH: Rgb = [0.34, 0.14, 0.12];
const BOWEL: Rgb = [0.42, 0.2, 0.17];
const BRAIN: Rgb = [0.44, 0.24, 0.24];
const EYE: Rgb = [0.72, 0.68, 0.6];
const IRIS: Rgb = [0.05, 0.035, 0.03];

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => {
  const l = len(a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const lerp = (a: V3, b: V3, t: number): V3 => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** A bump of height 1 centred on `c`, `w` wide. */
const bell = (t: number, c: number, w: number): number => Math.exp(-(((t - c) / w) ** 2));
/** How much of a turn round a limb faces `at`: 1 there, 0 a quarter turn away and beyond. */
const facing = (a: number, at: number, sharp = 1): number => Math.max(Math.cos(a - at), 0) ** sharp;
/** `v` with what lies along `n` taken out. */
const flat = (v: V3, n: V3): V3 => add(v, n, -dot(v, n));

/** A smooth curve through `points` (Catmull-Rom), `n` steps to a span. */
function curve(points: readonly V3[], n: number): V3[] {
  const out: V3[] = [];
  const at = (i: number): V3 => points[Math.min(points.length - 1, Math.max(0, i))]!;
  for (let i = 0; i + 1 < points.length; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1, 2].map(c => 0.5 * (2 * p1[c]! + (p2[c]! - p0[c]!) * t + (2 * p0[c]! - 5 * p1[c]! + 4 * p2[c]! - p3[c]!) * t2 + (3 * p1[c]! - p0[c]! - 3 * p2[c]! + p3[c]!) * t3)) as unknown as V3);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

interface LoftOptions {
  /** Round the tube, angle 0 faces this way (default +Z, the body's front). */
  front?: V3;
  /** A quarter turn on from the front faces this way, as nearly as the path allows (default +X). */
  side?: V3;
  /** The radius its flesh is drawn in to (`aIn`), along and round. Default: stays where it is. */
  core?: (t: number, a: number) => number;
  /** How thin the flesh is here, 0 thick to 1 skin over bone. */
  thin?: number | ((t: number, a: number) => number);
  /** Colour by place, over `rgb`. */
  tint?: (t: number, a: number) => Rgb;
  /** Where along the path each ring's `t` is, if the path is not evenly spaced. */
  ts?: readonly number[];
  /**
   * True for a limb's muscle: its fibres run along it and it ends in tendon, so each vertex is told where along it it is.
   * Anything else is told 0.5, and its fibres are read off the body's own up and down.
   */
  along?: boolean;
}

class Builder {
  readonly cage: RibSource[] = [];

  /** Keep ring ownership on the actual loft. One shared visibility bit
   * per pair above the organ bits, in a component unused on rigid bone. */
  rib(start: number, sides: number, bit: number): void {
    const first = this.index[start]!;
    this.cage.push({ first, sides, bit, rings: (this.count - first) / sides,
      reverse: this.index[start + 1] !== first + 1 });
    for (let i = first; i < this.count; i++) this.fibre[3*i+1] = -bit;
  }

  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly skin: number[] = [];
  readonly weight: number[] = [];
  readonly part: number[] = [];
  readonly tint: number[] = [];
  readonly inward: number[] = [];
  readonly fibre: number[] = [];
  readonly index: number[] = [];

  /** `detail` 1 the nearest level, 0.5 the next: fewer sides and rings. */
  constructor(readonly detail: number) {}

  get count(): number {
    return this.part.length;
  }

  /** Sides or rings at this level of detail, never under `least`. */
  n(full: number, least = 4): number {
    return Math.max(least, Math.round(full * this.detail));
  }

  vertex(p: V3, n: V3, bind: Bind, part: number, rgb: Rgb, inward: V3 = [0, 0, 0], u = 0.5, v = 0, thin = 0): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nor.push(n[0], n[1], n[2]);
    this.skin.push(bind[0], bind[1], 0, 0);
    this.weight.push(1 - bind[2], bind[2], 0, 0);
    this.part.push(part);
    this.tint.push(rgb[0], rgb[1], rgb[2]);
    this.inward.push(inward[0], inward[1], inward[2]);
    this.fibre.push(u, v, thin);
    return this.count - 1;
  }

  /** Normals of the vertices from `fromVertex` on, from the faces from `fromIndex` on: for shapes with no formula for them. */
  smooth(fromVertex: number, fromIndex: number): void {
    const p = this.pos, n = this.nor;
    for (let i = fromVertex * 3; i < n.length; i++) n[i] = 0;
    for (let i = fromIndex; i < this.index.length; i += 3) {
      const a = this.index[i]! * 3, b = this.index[i + 1]! * 3, c = this.index[i + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
      for (const o of [a, b, c]) { n[o] = n[o]! + fx; n[o + 1] = n[o + 1]! + fy; n[o + 2] = n[o + 2]! + fz; }
    }
    for (let i = fromVertex * 3; i < n.length; i += 3) {
      const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
      n[i] = n[i]! / l; n[i + 1] = n[i + 1]! / l; n[i + 2] = n[i + 2]! / l;
    }
  }

  /**
   * A tube swept along `path` whose radius varies round it as well as along it: `radius(t, a)`, `t` 0 to 1 along and `a`
   * radians round. A radius of zero at either end closes it.
   */
  loft(path: readonly V3[], radius: (t: number, a: number) => number, sides: number, bind: (t: number) => Bind, part: number, rgb: Rgb, o: LoftOptions = {}): void {
    const first = this.count;
    const firstIndex = this.index.length;
    const rings = path.length;
    let f: V3 = o.front ?? [0, 0, 1];
    const wantSide: V3 = o.side ?? [1, 0, 0];
    let handed = 1;
    for (let i = 0; i < rings; i++) {
      const tan = unit(sub(path[Math.min(i + 1, rings - 1)]!, path[Math.max(i - 1, 0)]!));
      // Carried along rather than rebuilt at each ring, which would twist the tube where the path bends.
      let ff = flat(f, tan);
      if (len(ff) < 1e-4) ff = flat(Math.abs(tan[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], tan);
      f = unit(ff);
      let s = cross(tan, f);
      if (i === 0) handed = dot(s, wantSide) < 0 ? -1 : 1;
      s = mul(s, handed);
      const t = o.ts ? o.ts[i]! : i / (rings - 1);
      for (let k = 0; k < sides; k++) {
        const a = (k / sides) * Math.PI * 2;
        const dir: V3 = [f[0] * Math.cos(a) + s[0] * Math.sin(a), f[1] * Math.cos(a) + s[1] * Math.sin(a), f[2] * Math.cos(a) + s[2] * Math.sin(a)];
        const r = radius(t, a);
        const core = o.core ? Math.min(o.core(t, a), r) : r;
        const thin = typeof o.thin === 'function' ? o.thin(t, a) : o.thin ?? 0;
        this.vertex(add(path[i]!, dir, r), dir, bind(t), part, o.tint ? o.tint(t, a) : rgb, mul(dir, core - r), o.along ? t : 0.5, a * r, thin);
      }
    }
    for (let i = 0; i + 1 < rings; i++) {
      for (let k = 0; k < sides; k++) {
        const a = first + i * sides + k;
        const b = first + i * sides + ((k + 1) % sides);
        const c = a + sides;
        const d = b + sides;
        if (handed > 0) this.index.push(a, b, c, b, d, c);
        else this.index.push(a, c, b, b, c, d);
      }
    }
    this.smooth(first, firstIndex);
  }

  /** A swept tube with one radius a ring. Radii of zero close the ends. `squash` flattens it along its side vector. */
  tube(path: readonly V3[], radius: (t: number, i: number) => number, sides: number, bind: (t: number) => Bind, part: number, rgb: Rgb, squash = 1, up: V3 = [0, 1, 0]): void {
    const rings: number[] = [];
    let side = unit(cross(sub(path[1]!, path[0]!), Math.abs(dot(unit(sub(path[1]!, path[0]!)), up)) > 0.9 ? [1, 0, 0] : up));
    for (let i = 0; i < path.length; i++) {
      const tan = unit(sub(path[Math.min(i + 1, path.length - 1)]!, path[Math.max(i - 1, 0)]!));
      side = unit(sub(side, [tan[0] * dot(side, tan), tan[1] * dot(side, tan), tan[2] * dot(side, tan)]));
      const other = cross(tan, side);
      const t = i / (path.length - 1);
      const r = radius(t, i);
      rings.push(this.count);
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        const c = Math.cos(a) * squash;
        const d = Math.sin(a);
        const n: V3 = [side[0] * c + other[0] * d, side[1] * c + other[1] * d, side[2] * c + other[2] * d];
        this.vertex(add(path[i]!, n, r), unit(n), bind(t), part, rgb);
      }
    }
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let s = 0; s < sides; s++) {
        const a = rings[i]! + s;
        const b = rings[i]! + ((s + 1) % sides);
        const c = rings[i + 1]! + s;
        const d = rings[i + 1]! + ((s + 1) % sides);
        this.index.push(a, b, c, b, d, c);
      }
    }
  }

  /**
   * A lumpy ellipsoid. Nothing wet is a clean ball. `shrink` is how far towards its middle its flesh is drawn in (`aIn`),
   * `thin` how thin that flesh is (a blob is a shell with nothing under it, so one that is flesh is given a low `thin`:
   * fire shrinks it but burns no gaps in it), `tint` its colour by direction.
   */
  blob(center: V3, radii: V3, rows: number, cols: number, bind: Bind, part: number, rgb: Rgb, lumps: number, rnd: () => number, shrink = 0, thin = 0, tint?: (n: V3) => Rgb): void {
    const phaseA = rnd() * 6.28;
    const phaseB = rnd() * 6.28;
    const first = this.count;
    for (let i = 0; i <= rows; i++) {
      const v = (i / rows) * Math.PI;
      for (let j = 0; j < cols; j++) {
        const u = (j / cols) * Math.PI * 2;
        const n: V3 = [Math.sin(v) * Math.cos(u), Math.cos(v), Math.sin(v) * Math.sin(u)];
        const bump = 1 + lumps * (Math.sin(u * 3 + phaseA + v * 2) * 0.6 + Math.sin(v * 5 + phaseB) * 0.4);
        const off: V3 = [n[0] * radii[0] * bump, n[1] * radii[1] * bump, n[2] * radii[2] * bump];
        this.vertex(add(center, off), unit([n[0] / radii[0], n[1] / radii[1], n[2] / radii[2]]), bind, part, tint ? tint(n) : rgb, mul(off, -shrink), 0.5, u * radii[0], thin);
      }
    }
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < cols; j++) {
        const a = first + i * cols + j;
        const b = first + i * cols + ((j + 1) % cols);
        const c = a + cols;
        const d = b + cols;
        this.index.push(a, b, c, b, d, c);
      }
    }
  }

  /**
   * A layer of flesh over the bone built between two marks (vertices `fromVertex` to `toVertex`, faces `fromIndex` to
   * `toIndex`): the same surface stood `out` metres off along its normals, which is drawn back in to it (`aIn`). Only
   * bone is covered, and `keep` leaves places bare.
   */
  skinOver(fromVertex: number, toVertex: number, fromIndex: number, toIndex: number, out: number, bind: Bind, rgb: Rgb, thin: number, keep: (p: V3, i: number) => boolean): void {
    const map = new Int32Array(toVertex - fromVertex).fill(-1);
    for (let i = fromVertex; i < toVertex; i++) {
      if ((this.part[i]! & 7) !== Part.bone) continue;
      const p: V3 = [this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!];
      if (!keep(p, i)) continue;
      const n: V3 = [this.nor[i * 3]!, this.nor[i * 3 + 1]!, this.nor[i * 3 + 2]!];
      map[i - fromVertex] = this.vertex(add(p, n, out), n, bind, this.part[i] === Part.bone + FacePart.jaw * 8 ? Part.muscle + FacePart.jaw * 8 : Part.muscle, rgb, mul(n, -out * 0.85), 0.5, this.fibre[i * 3 + 1]!, thin);
    }
    for (let i = fromIndex; i < toIndex; i += 3) {
      const a = map[this.index[i]! - fromVertex]!, b = map[this.index[i + 1]! - fromVertex]!, c = map[this.index[i + 2]! - fromVertex]!;
      if (a >= 0 && b >= 0 && c >= 0) this.index.push(a, b, c);
    }
  }
}

/** Bone with the most weight on each vertex. */
function dominant(model: LoadedModel): Uint8Array {
  const si = model.attributes.skinIndex!.array as Uint8Array;
  const sw = model.attributes.skinWeight!.array as Uint8Array;
  const out = new Uint8Array(model.attributes.position.count);
  for (let i = 0; i < out.length; i++) {
    let best = 0;
    for (let k = 1; k < 4; k++) if (sw[i * 4 + k]! > sw[i * 4 + best]!) best = k;
    out[i] = si[i * 4 + best]!;
  }
  return out;
}

const percentile = (values: number[], p: number): number => {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  return values[Math.min(values.length - 1, Math.floor(values.length * p))]!;
};

/** Mid-range distance of a limb's skin from its bone. Armour pads the top of that range, so the top is no use. */
function limbRadius(pos: ArrayLike<number>, owner: Uint8Array, bone: number, a: V3, b: V3): number {
  const ab = sub(b, a);
  const ab2 = dot(ab, ab);
  if (ab2 <= 1e-8) return 0;
  const out: number[] = [];
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== bone) continue;
    const p: V3 = [pos[i * 3]!, pos[i * 3 + 1]!, pos[i * 3 + 2]!];
    const t = Math.min(1, Math.max(0, dot(sub(p, a), ab) / ab2));
    if (t < 0.15 || t > 0.85) continue;
    out.push(len(sub(p, add(a, ab, t))));
  }
  return percentile(out, 0.35);
}

/** The box round the skin one bone owns, a little inside its extremes. */
function boneBox(pos: ArrayLike<number>, owner: Uint8Array, bone: number, within?: (y: number) => boolean): { min: V3; max: V3 } | null {
  const xs: number[] = [], ys: number[] = [], zs: number[] = [];
  for (let i = 0; i < owner.length; i++) {
    if (owner[i] !== bone || (within && !within(pos[i * 3 + 1]!))) continue;
    xs.push(pos[i * 3]!); ys.push(pos[i * 3 + 1]!); zs.push(pos[i * 3 + 2]!);
  }
  if (xs.length < 8) return null;
  return {
    min: [percentile(xs, 0.03), percentile(ys, 0.02), percentile(zs, 0.03)],
    max: [percentile(xs, 0.97), percentile(ys, 0.995), percentile(zs, 0.97)],
  };
}

interface Slice {
  halfX: number;
  front: number;
  back: number;
}

/** The trunk's cross-section by height, from the skin itself. */
function torsoSlices(pos: ArrayLike<number>, owner: Uint8Array, y0: number, y1: number, n: number): Slice[] {
  const xs: number[][] = Array.from({ length: n }, () => []);
  const zs: number[][] = Array.from({ length: n }, () => []);
  for (let i = 0; i < owner.length; i++) {
    const o = owner[i]!;
    if (o !== B.hips && o !== B.spine && o !== B.chest) continue;
    const k = Math.floor(((pos[i * 3 + 1]! - y0) / (y1 - y0)) * n);
    if (k < 0 || k >= n) continue;
    xs[k]!.push(Math.abs(pos[i * 3]!));
    zs[k]!.push(pos[i * 3 + 2]!);
  }
  return xs.map((x, k) => ({ halfX: percentile(x, 0.9), front: percentile(zs[k]!, 0.92), back: percentile(zs[k]!, 0.08) }));
}

function sliceAt(slices: readonly Slice[], y0: number, y1: number, y: number): Slice {
  const f = Math.min(slices.length - 1.001, Math.max(0, ((y - y0) / (y1 - y0)) * slices.length - 0.5));
  const i = Math.floor(f);
  const a = slices[i]!;
  const b = slices[i + 1]!;
  const t = f - i;
  return { halfX: mix(a.halfX, b.halfX, t), front: mix(a.front, b.front, t), back: mix(a.back, b.back, t) };
}

/**
 * What the skin says about the body under it: each limb segment's flesh radius, by humanoid bone. Whoever strips a limb
 * needs it to say how thick the limb is there (`Character.stripLimb`), and the builder fits its sleeves and bones to it.
 */
export interface BodyMeasure {
  /** Flesh radius by `HumanoidBone` index: the four segments of each side. 0 for everything else. */
  flesh: Float32Array;
  slices?: Slice[];
  volumes?: readonly VolumeShape[];
}

export function measureBody(model: LoadedModel, rig: RigDef, bind: readonly THREE.Vector3[]): BodyMeasure {
  const pos = model.attributes.position.array as Float32Array;
  const owner = dominant(model);
  const at = (b: number): V3 => [bind[b]!.x, bind[b]!.y, bind[b]!.z];
  const scale = rig.height / 1.85;
  const flesh = new Float32Array(Object.keys(B).length);
  const seg = (bone: number, child: number, fallback: number) => {
    flesh[bone] = limbRadius(pos, owner, bone, at(bone), at(child)) || fallback * scale;
  };
  seg(B.upperArmL, B.foreArmL, 0.05); seg(B.foreArmL, B.handL, 0.04);
  seg(B.upperArmR, B.foreArmR, 0.05); seg(B.foreArmR, B.handR, 0.04);
  seg(B.thighL, B.shinL, 0.08); seg(B.shinL, B.footL, 0.055);
  seg(B.thighR, B.shinR, 0.08); seg(B.shinR, B.footR, 0.055);
  if (!Gore5.bulk || !Gore5.tissue) return { flesh };
  const y0 = bind[B.hips]!.y - 0.12 * scale, y1 = bind[B.neck]!.y + 0.02 * scale;
  const slices = torsoSlices(pos, owner, y0, y1, 12);
  const volumes = fitVolumes(bind, flesh, scale, y0, y1, y => sliceAt(slices, y0, y1, y),
    (bone, near) => boneBox(pos, owner, bone, near));
  return { flesh, slices, volumes };
}

/** The trunk's flesh, lofted through the cross-sections of the skin. Thin over the ribs, thick over the belly. */
function addTrunk(g: Builder, slices: readonly Slice[], y0: number, y1: number, hips: V3, spine: V3, chest: V3, neck: V3, scale: number): void {
  const rings = g.n(19, 11);
  const sides = g.n(22, 12);
  const first = g.count;
  const low = hips[1] - 0.09 * scale;
  const high = neck[1] + 0.02 * scale;
  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1);
    const y = mix(low, high, t);
    const s = sliceAt(slices, y0, y1, y);
    const end = r === 0 || r === rings - 1 ? 0.6 : 1;
    const rx = s.halfX * FLESH_FIT * end;
    const rz = (s.front - s.back) * 0.5 * FLESH_FIT * end;
    const cz = (s.front + s.back) * 0.5;
    const bind: Bind = y < spine[1] ? [B.hips, B.spine, Math.max(0, (y - hips[1]) / (spine[1] - hips[1]))] : y < chest[1] ? [B.spine, B.chest, (y - spine[1]) / (chest[1] - spine[1]) * 0.7] : [B.chest, B.chest, 0];
    // Skin over bone on the chest, where the ribs are; a thick wall on the belly.
    const thin = 0.05 + 0.6 * smooth(chest[1] - 0.1 * scale, chest[1] + 0.02 * scale, y);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const d = Math.sin(a);
      // Drawn in to the cage on the chest, so where burnt flesh has gone it has sunk on to the ribs; a little more on
      // the belly, which has nothing hard under it.
      const pull = -(0.12 + 0.06 * (1 - thin));
      g.vertex([c * rx, y, cz + d * rz], unit([rx > 1e-5 ? c / rx : c, 0, rz > 1e-5 ? d / rz : d]), bind, Part.muscle, RED_MEAT, [c * rx * pull, 0, d * rz * pull], 0.5, a * rx, thin);
    }
  }
  for (let r = 0; r + 1 < rings; r++) {
    for (let k = 0; k < sides; k++) {
      const a = first + r * sides + k;
      const b = first + r * sides + ((k + 1) % sides);
      const c = a + sides;
      const d = b + sides;
      g.index.push(a, c, b, b, c, d);
    }
  }
}

/**
 * The trunk as muscles (gore 13). One surface, raised into the masses that lie on a man: two chest muscles with a groove
 * between them and a hard lower edge, the belly in two columns of blocks, the flanks, the fingers over the ribs, the wide
 * muscles of the back, the ones down the spine and those up to the neck. `aIn` is how much meat there is, straight in to
 * the ribs, which is how thick its solid edge is where it is torn (flesh/walls.ts). `aFibre.y` past 50 is which way it
 * runs: 100 and the angle from level.
 */
function addMasses(g: Builder, slices: readonly Slice[], y0: number, y1: number, hips: V3, spine: V3, chest: V3, neck: V3, scale: number): void {
  const rings = g.n(46, 20), sides = g.n(64, 28), first = g.count, firstIndex = g.index.length;
  const low = hips[1] - 0.09 * scale, high = neck[1] + 0.02 * scale, H = scale;
  const dome = (x: number) => Math.sqrt(Math.max(0, 1 - x));
  const pecY = mix(chest[1], neck[1], 0.47), beltY = hips[1] + 0.01 * H, ribY = chest[1] - 0.035 * H;
  const mass = (y: number, u: number, front: boolean): { up: number; run: number } => {
    const k = Math.abs(u), s = Math.sign(u) || 1;
    let up = 0, run = 0;
    const take = (h: number, angle: number) => { if (h > up) { up = h; run = angle; } };
    if (front) {
      const py = (y - pecY) / (0.088 * H);
      take(0.0185 * dome(((k - 0.47) / 0.44) ** 2 + py * py) ** 0.75, s * (0.12 - py * 0.42));
      if (y < chest[1] + 0.01 * H) {
        const column = dome(((k - 0.19) / 0.18) ** 2), block = Math.abs(Math.sin((y - beltY) / (0.064 * H) * Math.PI)) ** 0.45;
        take(0.0115 * column * (0.3 + 0.7 * block) * smooth(low, beltY + 0.02 * H, y), Math.PI / 2);
      }
      take(0.0075 * bell(y, (beltY + ribY) / 2, 0.11 * H) * smooth(0.36, 0.5, k) * (0.8 + 0.2 * Math.sin(y * 84 / H + k * 9)), s * 0.95);
      take(0.0085 * smooth(0.66, 0.84, k) * bell(y, chest[1] + 0.005 * H, 0.075 * H) * Math.max(0, Math.sin(y * 112 / H + k * 7)) ** 0.6, -s * 0.7);
      take(0.006 * smooth(neck[1] - 0.09 * H, neck[1] - 0.03 * H, y) * smooth(0.12, 0.4, k), s * 0.5);
    } else {
      take(0.0125 * dome(((k - 0.15) / 0.17) ** 2) * (1 - 0.5 * smooth(chest[1] + 0.05 * H, neck[1], y)), Math.PI / 2);
      take(0.0125 * dome(((k - 0.66) / 0.42) ** 2 + ((y - chest[1] + 0.01 * H) / (0.125 * H)) ** 2) ** 0.8, -s * 0.6);
      take(0.0115 * dome((k / 0.62) ** 2 + ((y - neck[1] + 0.03 * H) / (0.13 * H)) ** 2) ** 0.8, s * 0.55);
      take(0.006 * bell(y, beltY + 0.02 * H, 0.08 * H), -s * 0.8);
    }
    return { up: up * H, run };
  };
  for (let r = 0; r < rings; r++) {
    const y = mix(low, high, r / (rings - 1)), s = sliceAt(slices, y0, y1, y), end = r === 0 || r === rings - 1 ? 0.6 : 1;
    const hx = s.halfX, hz = (s.front - s.back) * 0.5, cz = (s.front + s.back) * 0.5;
    const bind: Bind = y < spine[1] ? [B.hips, B.spine, Math.max(0, (y - hips[1]) / (spine[1] - hips[1]))] : y < chest[1] ? [B.spine, B.chest, (y - spine[1]) / (chest[1] - spine[1]) * 0.7] : [B.chest, B.chest, 0];
    const thin = 0.05 + 0.6 * smooth(chest[1] - 0.1 * scale, chest[1] + 0.02 * scale, y);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2, c = Math.cos(a), d = Math.sin(a);
      const n = unit([c / hx, 0, d / hz]), m = mass(y, c, d >= 0);
      const x = c * hx * 0.835 * end + n[0] * m.up, z = d * hz * 0.835 * end + n[2] * m.up;
      // Straight in to the cage, or through the belly's wall where there is none.
      const cage = cageAt(slices, y0, y1, y, chest, neck, scale), over = 1 - Math.min(0.97, 1 / Math.hypot(x / cage.rx, z / cage.rz));
      const depth = Math.max(Math.hypot(x, z) * over, (0.009 + 0.011 * smooth(chest[1] - 0.05 * H, chest[1] - 0.12 * H, y)) * H);
      const l = Math.hypot(x, z) || 1;
      g.vertex([x, y, cz + z], n, bind, Part.muscle, RED_MEAT, [-x / l * depth, 0, -z / l * depth], 0.5, 100 + m.run, thin);
    }
  }
  for (let r = 0; r + 1 < rings; r++) for (let k = 0; k < sides; k++) {
    const a = first + r * sides + k, b = first + r * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
    g.index.push(a, c, b, b, c, d);
  }
  g.smooth(first, firstIndex);
}

/** Half width and half depth of the inside of the rib cage at a height: what the ribs are bent round, a little within them. */
function cageAt(slices: readonly Slice[], y0: number, y1: number, y: number, chest: V3, neck: V3, scale: number): { rx: number; rz: number; cz: number } {
  const s = sliceAt(slices, y0, y1, y), top = neck[1] - 0.05 * scale, bottom = chest[1] - 0.08 * scale;
  const t = clamp01((top - y) / (top - bottom)), taper = mix(0.68, 1, Math.min(1, (t + 0.1) * 2));
  // Under the ribs it is the lining of the belly, drawn in a little.
  const fit = CAGE_FIT * 0.968 * mix(1, 0.94, smooth(bottom, bottom - 0.08 * scale, y));
  return { rx: s.halfX * fit * taper, rz: (s.front - s.back) * 0.5 * fit, cz: (s.front + s.back) * 0.5 };
}

/**
 * The meat between the ribs, and behind it the lining of the chest and belly: a closed bag the ribs lie half sunk in. It is
 * what shows between two ribs from in front, and the red far wall of an opened body from inside.
 */
function addWeb(g: Builder, slices: readonly Slice[], y0: number, y1: number, hips: V3, spine: V3, chest: V3, neck: V3, scale: number): void {
  const rings = g.n(34, 16), sides = g.n(44, 22), first = g.count, firstIndex = g.index.length;
  const low = hips[1] - 0.05 * scale, high = neck[1] - 0.012 * scale;
  for (let r = 0; r < rings; r++) {
    const t = r / (rings - 1), y = mix(low, high, t), c = cageAt(slices, y0, y1, y, chest, neck, scale), end = Math.min(1, Math.min(t, 1 - t) / 0.06 + 0.15);
    const bind: Bind = y < spine[1] ? [B.hips, B.spine, Math.max(0, (y - hips[1]) / (spine[1] - hips[1]))] : y < chest[1] ? [B.spine, B.chest, (y - spine[1]) / (chest[1] - spine[1]) * 0.7] : [B.chest, B.chest, 0];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2, x = Math.cos(a) * c.rx * end, z = Math.sin(a) * c.rz * end, l = Math.hypot(x, z) || 1;
      g.vertex([x, y, c.cz + z], unit([x, 0, z]), bind, Part.muscle + WEB_SUB * 8, RED_MEAT, [-x / l * 0.006, 0, -z / l * 0.006], 0.5, 100 + (Math.cos(a) > 0 ? 0.35 : -0.35), 0.4);
    }
  }
  for (let r = 0; r + 1 < rings; r++) for (let k = 0; k < sides; k++) {
    const a = first + r * sides + k, b = first + r * sides + ((k + 1) % sides), c = a + sides, d = b + sides;
    g.index.push(a, c, b, b, c, d);
  }
  g.smooth(first, firstIndex);
}

interface BoneShape {
  /** Knobs at the two ends, as a share of the shaft's radius added. */
  knobA: number;
  knobB: number;
  /** The ends spread sideways (condyles), front to back kept. */
  wideA?: number;
  wideB?: number;
  /** A ridge down the front of the shaft: a shin bone is three-sided. */
  ridge?: number;
  /** How far the middle of the shaft bows, in radii, and which way. */
  bow?: number;
  bowDir?: V3;
  side?: V3;
}

/** Where the rings of a long bone sit: crowded at the ends, where its knobs are. */
const BONE_TS = [0, 0.012, 0.035, 0.07, 0.12, 0.2, 0.34, 0.5, 0.66, 0.8, 0.88, 0.93, 0.965, 0.988, 1];
const BONE_TS_FAR = [0, 0.03, 0.09, 0.25, 0.5, 0.75, 0.91, 0.97, 1];

/** A long bone: a shaft that narrows at its waist, between two knobbed ends that round off. */
function longBone(g: Builder, a: V3, b: V3, r: number, bone: number, s: BoneShape): void {
  const ts = g.detail >= 1 ? BONE_TS : BONE_TS_FAR;
  const axis = unit(sub(b, a));
  const bow = s.bow ? mul(unit(flat(s.bowDir ?? [0, 0, 1], axis)), s.bow * r) : null;
  const path = ts.map(t => (bow ? add(lerp(a, b, t), bow, Math.sin(t * Math.PI)) : lerp(a, b, t)));
  const cap = (t: number): number => {
    const e = Math.min(t, 1 - t) / 0.035;
    return e >= 1 ? 1 : Math.sqrt(Math.max(0, 1 - (1 - e) * (1 - e)));
  };
  g.loft(path, (t, ang) => {
    const ea = bell(t, 0.05, 0.085), eb = bell(t, 0.95, 0.085);
    const waist = 0.86 + 0.14 * (2 * t - 1) ** 2;
    const wide = 1 + ((s.wideA ?? 0) * ea + (s.wideB ?? 0) * eb) * -Math.cos(2 * ang);
    const ridge = 1 + (s.ridge ?? 0) * facing(ang, 0, 3) * (1 - ea) * (1 - eb);
    return r * waist * (1 + s.knobA * ea + s.knobB * eb) * wide * ridge * cap(t);
  }, g.n(8, 5), () => [bone, bone, 0], Part.bone, BONE_RGB, { ts, side: s.side });
}

/** How one limb segment's muscle is shaped: its radius along and round, as a share of the segment's flesh radius. */
type Form = (t: number, a: number) => number;

/** `out` is the angle that faces away from the body's middle. */
const upperArmForm = (out: number): Form => (t, a) =>
  (0.74 + 0.2 * bell(t, 0.45, 0.34) + 0.17 * bell(t, 0.5, 0.22) * facing(a, 0, 1.5) + 0.13 * bell(t, 0.42, 0.28) * facing(a, Math.PI, 1.5) + 0.2 * bell(t, 0.1, 0.16) * facing(a, out))
  * (1 - 0.2 * smooth(0.8, 1, t)) * (1 + 0.03 * Math.cos(3 * a + 1));
const foreArmForm = (out: number): Form => (t, a) =>
  mix(1, 0.56, smooth(0.25, 1, t)) * (0.82 + 0.2 * bell(t, 0.2, 0.2) + 0.12 * bell(t, 0.18, 0.16) * facing(a, out))
  // The wrist is wider than it is deep.
  * (1 + 0.16 * smooth(0.4, 1, t) * -Math.cos(2 * a)) * (1 + 0.03 * Math.cos(4 * a + 0.6));
const thighForm = (out: number): Form => (t, a) =>
  mix(1, 0.7, smooth(0.08, 1, t)) * (0.9 + 0.1 * bell(t, 0.4, 0.3) * facing(a, 0) + 0.09 * bell(t, 0.5, 0.3) * facing(a, Math.PI) + 0.1 * bell(t, 0.82, 0.1) * (facing(a, out * 0.6, 2) + facing(a, -out * 0.55, 2)))
  * (1 + 0.03 * Math.cos(4 * a));
const calfForm = (out: number): Form => (t, a) =>
  // The calf is all at the back and high up; the front of the shin is skin on bone; it ends as a tendon behind the ankle.
  (mix(0.84, 0.46, smooth(0.3, 0.95, t)) + 0.32 * bell(t, 0.27, 0.2) * facing(a, Math.PI, 1.2) * (1 + 0.1 * Math.cos(2 * (a - Math.PI) + out)) - 0.1 * facing(a, 0) * (1 - bell(t, 0.5, 0.6) * 0.3)
  + 0.07 * smooth(0.7, 1, t) * facing(a, Math.PI, 4)) * (1 + 0.025 * Math.cos(3 * a + out));

/**
 * One limb segment's muscle: a sleeve with its form, which is drawn in to its bone. Rings about every two centimetres.
 * `tendon` false for a muscle that does not run out into tendon at its ends (the neck).
 */
function sleeve(g: Builder, a: V3, b: V3, r: number, boneR: number, bone: number, form: Form, side: V3, thin: number | ((t: number, a: number) => number), tendon = true): void {
  const rings = Math.max(6, Math.round((len(sub(b, a)) / 0.021) * g.detail));
  const path: V3[] = [];
  for (let i = 0; i <= rings; i++) path.push(lerp(a, b, i / rings));
  g.loft(path, (t, ang) => (t <= 0 || t >= 1 ? 0 : r * Math.min(form(t, ang), 1.12) * Math.min(1, Math.min(t, 1 - t) / 0.06 + 0.45)), g.n(14, 8), () => [bone, bone, 0], Part.muscle, RED_MEAT, {
    side, thin, core: () => boneR * 1.2, along: tendon,
  });
}

/** A jagged spike of bone, dormant until `joint` breaks. */
function spike(g: Builder, base: V3, tip: V3, r: number, bone: number, joint: number, rnd: () => number): void {
  const path: V3[] = [];
  const rings = 5;
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const wander = (1 - t) * t * r * 2;
    path.push(add(add(base, sub(tip, base), t), [(rnd() - 0.5) * wander, (rnd() - 0.5) * wander, (rnd() - 0.5) * wander]));
  }
  g.tube(path, (t, i) => (i === rings ? 0 : r * (1 - t * t) * (0.75 + rnd() * 0.5)), 5, () => [bone, bone, 0], Part.shard + joint * 8, BONE_RGB);
}

/** Where the spine runs: well back in the trunk, but not against the skin. */
const spineZ = (s: Slice): number => mix(s.back, s.front, 0.24);

/** The first rings of the ribs, clavicles and sternum used to be open. Trace a
 * section anywhere along them, including through that first ring.
 * Read its winding from the wall. Leave the existing normals intact. */
function closeCageEnd(g: Builder, start: number, sides: number): void {
  if (!Gore6.cutting) return;
  const a = g.index[start]!, reverse = g.index[start + 1] === a + 1;
  for (let i = 1; i < sides - 1; i++) {
    if (reverse) g.index.push(a, a + i + 1, a + i);
    else g.index.push(a, a + i, a + i + 1);
  }
}

function addCage(g: Builder, slices: readonly Slice[], y0: number, y1: number, chest: V3, neck: V3, scale: number): void {
  const top = neck[1] - 0.05 * scale;
  const bottom = chest[1] - 0.08 * scale;
  const ribs = 10;
  const steps = g.n(11, 7);
  for (let i = 0; i < ribs; i++) {
    const t = i / (ribs - 1);
    const yBack = mix(top, bottom, t);
    const drop = mix(0.05, 0.11, t) * scale;
    const floating = i >= ribs - 2;
    const end = floating ? 0.35 - (i - (ribs - 2)) * 0.5 : Math.PI / 2 - mix(0.1, 0.34, t);
    for (const side of [1, -1]) {
      const back = sliceAt(slices, y0, y1, yBack);
      // Every rib starts from the spine, and swings out and round from there.
      const path: V3[] = [[side * 0.014 * scale, yBack, spineZ(back)]];
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const angle = mix(-Math.PI / 2 + 0.28, end, u);
        const y = yBack - drop * u * u - 0.015 * scale * Math.sin(u * Math.PI);
        const s = sliceAt(slices, y0, y1, y);
        const rz = (s.front - s.back) * 0.5 * CAGE_FIT;
        const cz = (s.front + s.back) * 0.5;
        // Narrow at the top of the chest and widest low down, whatever the gear on the outside says.
        const taper = mix(0.68, 1, Math.min(1, (t + 0.1) * 2));
        path.push([side * s.halfX * CAGE_FIT * taper * Math.cos(angle), y, cz + rz * Math.sin(angle)]);
      }
      const start = g.index.length, sides = g.n(6, 4);
      g.tube(path, (_t, k) => (k === 0 ? 0.006 * scale : k === steps + 1 ? 0 : 0.0075 * scale), sides, () => [B.chest, B.chest, 0], Part.bone, BONE_RGB, 0.7);
      g.rib(start, sides, i + 7);
      closeCageEnd(g, start, sides);
    }
  }
  const s = sliceAt(slices, y0, y1, mix(top, bottom, 0.4));
  const front = (s.front + s.back) * 0.5 + (s.front - s.back) * 0.5 * CAGE_FIT;
  // Breast bone: a flat blade, wide at the top, that the ribs run in to.
  const start = g.index.length, sides = g.n(8, 6);
  g.loft(
    curve([[0, top - 0.012 * scale, front - 0.012 * scale], [0, mix(top, bottom, 0.22), front], [0, mix(top, bottom, 0.5), front + 0.004 * scale], [0, mix(top, bottom, 0.74) - 0.02 * scale, front - 0.002 * scale]], g.n(3, 2)),
    (t, a) => (t >= 1 ? 0 : (0.005 + (0.0145 - 0.006 * smooth(0.1, 0.45, t) - 0.004 * smooth(0.75, 1, t)) * Math.abs(Math.sin(a))) * scale * Math.min(1, t / 0.08 + 0.5)),
    sides, () => [B.chest, B.chest, 0], Part.bone, BONE_RGB,
  );
  g.rib(start, sides, ribs + 7);
  closeCageEnd(g, start, sides);
}

const SPINE_RIM_RGB: Rgb = [0.84, 0.76, 0.54];
const SPINE_DISC_RGB: Rgb = [0.32, 0.36, 0.42];

function addSpine(g: Builder, hips: V3, chest: V3, neck: V3, head: V3, slices: readonly Slice[], y0: number, y1: number, scale: number): void {
  const bottom = hips[1] - 0.04 * scale;
  const top = head[1] + 0.02 * scale;
  const span = Math.max(top - bottom, 1e-3);
  const posAt = (t: number): V3 => {
    const y = mix(bottom, top, t);
    const s = sliceAt(slices, y0, y1, Math.min(y, neck[1]));
    const z = y > neck[1] ? mix(neck[2], head[2], (y - neck[1]) / Math.max(top - neck[1], 1e-3)) - 0.03 * scale : spineZ(s);
    return [0, y, z];
  };
  const bind = (t: number): Bind => {
    const y = mix(bottom, top, t);
    if (y < hips[1] + 0.1 * scale) return [B.hips, B.spine, 0.3];
    if (y < chest[1]) return [B.spine, B.chest, Math.max(0, (y - chest[1]) / (0.08 * scale) + 1) * 0.5];
    return y < neck[1] ? [B.chest, B.chest, 0] : [B.neck, B.head, 0.4];
  };

  // Distinct stacked vertebrae: flared bright ivory endplate rims, slightly concave hourglass body waist,
  // subtle anterior ridge, short posterior spinous nub, and recessed cool-grey intervertebral disc grooves.
  // LOD 0: 12 segments * 4 rings + 2 end caps = 50 rings, 8 sides -> 784 tris (+420 tris vs legacy 364).
  // LOD 1: 7 segments * 3 rings + 2 end caps = 23 rings, 5 sides -> 220 tris (+80 tris vs legacy 140).
  const isFull = g.detail >= 1;
  const segs = isFull ? 12 : 7;
  const sides = isFull ? 8 : 5;
  const sub = isFull ? [0.0, 0.17, 0.50, 0.83] : [0.0, 0.25, 0.75];
  const ts: number[] = [0];
  const kind: number[] = [-1]; // -1 = cap, 0 = disc trough, 1 = endplate rim, 2 = body waist
  for (let v = 0; v < segs; v++) {
    for (let k = 0; k < sub.length; k++) {
      const t = (v + sub[k]!) / segs;
      if (t <= 0.002 || t >= 0.998) continue;
      ts.push(t);
      kind.push(k === 0 ? 0 : (isFull && k === 2 ? 2 : 1));
    }
  }
  ts.push(1);
  kind.push(-1);

  const path = ts.map(posAt);
  const ringKind = (t: number): number => {
    // ts is tiny and monotonically increasing; direct nearest lookup keeps Builder.loft contract intact.
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < ts.length; i++) {
      const d = Math.abs(ts[i]! - t);
      if (d < bestD) { bestD = d; best = i; }
    }
    return kind[best]!;
  };

  // Regional barrel sizing (lumbar widest -> thoracic medium -> cervical compact).
  const bodyR = (t: number): number => {
    const y = mix(bottom, top, t);
    const uNeck = clamp01((y - chest[1]) / Math.max(neck[1] - chest[1], 1e-3));
    const uChest = clamp01((y - hips[1]) / Math.max(chest[1] - hips[1], 1e-3));
    const r = y < chest[1] ? mix(0.0205, 0.0185, uChest) : y < neck[1] ? mix(0.0185, 0.0142, uNeck) : 0.0135;
    return r * scale;
  };
  const endFade = (t: number): number => Math.min(1, Math.min(t, 1 - t) * (span / (0.022 * scale)));

  g.loft(
    path,
    (t, a) => {
      if (t <= 0 || t >= 1) return 0;
      const k = ringKind(t);
      const base = bodyR(t) * endFade(t);
      // Kidney/barrel cross-section: slightly wider laterally (sin²a), subtle anterior median ridge (a=0).
      const sinA = Math.sin(a);
      const wide = 1 + 0.22 * sinA * sinA;
      const antRidge = 1 + 0.07 * facing(a, 0, 3);
      if (k === 0) {
        // Recessed intervertebral disc groove.
        return base * 0.72 * (1 + 0.14 * sinA * sinA);
      }
      if (k === 1) {
        // Flared vertebral endplate rim + subtle lateral ridge.
        return base * 1.14 * wide * antRidge;
      }
      // Mid-body subtle hourglass waist + short posterior spinous nub (a = PI).
      const spinousNub = 1 + 0.52 * facing(a, Math.PI, 4);
      return base * 0.96 * wide * antRidge * spinousNub;
    },
    sides,
    bind,
    Part.bone,
    BONE_RGB,
    {
      ts,
      front: [0, 0, 1],
      side: [1, 0, 0],
      tint: (t, a) => {
        const k = ringKind(t);
        if (k === 0) return SPINE_DISC_RGB;
        if (k === 1) return SPINE_RIM_RGB;
        // Slight warm shading in the concave waist and bright highlight along anterior ridge/spinous nub.
        const hi = 0.06 * facing(a, 0, 2) + 0.08 * facing(a, Math.PI, 4);
        return [
          Math.min(1, BONE_RGB[0] + hi),
          Math.min(1, BONE_RGB[1] + hi),
          Math.min(1, BONE_RGB[2] + hi * 0.8),
        ];
      },
    },
  );
}

function addPelvis(g: Builder, hips: V3, s: Slice, rnd: () => number, scale: number): void {
  const wide = s.halfX * 0.72;
  const cz = (s.front + s.back) * 0.5;
  for (const side of [1, -1]) {
    g.blob([side * wide * 0.72, hips[1] + 0.015 * scale, cz - 0.02 * scale], [wide * 0.5, 0.082 * scale, 0.05 * scale], g.n(7, 5), g.n(10, 7), [B.hips, B.hips, 0], Part.bone, BONE_RGB, 0.07, rnd);
  }
  g.blob([0, hips[1] - 0.04 * scale, cz - 0.045 * scale], [wide * 0.34, 0.075 * scale, 0.03 * scale], g.n(6, 4), g.n(8, 6), [B.hips, B.hips, 0], Part.bone, BONE_RGB, 0.05, rnd);
}

function addOrgans(g: Builder, slices: readonly Slice[], y0: number, y1: number, chest: V3, neck: V3, spine: V3, hips: V3, rnd: () => number, scale: number): void {
  const inner = (y: number) => {
    const s = sliceAt(slices, y0, y1, y);
    return { rx: s.halfX * CAGE_FIT * 0.86, rz: (s.front - s.back) * 0.5 * CAGE_FIT * 0.86, cz: (s.front + s.back) * 0.5 };
  };
  const lungY = mix(chest[1], neck[1], 0.42);
  const lung = inner(lungY);
  const heartY = mix(chest[1], neck[1], 0.28);
  const chestBind: Bind = [B.chest, B.chest, 0];
  const lungRy = (neck[1] - chest[1]) * 0.46;
  for (const side of [1, -1]) {
    // His left is +X.
    g.blob([side * lung.rx * 0.52, lungY, lung.cz - lung.rz * 0.08], [lung.rx * 0.5, lungRy, lung.rz * 0.84], g.n(9, 6), g.n(12, 8), chestBind, Part.organ + (side > 0 ? Organ.lungL : Organ.lungR) * 8, LUNG, 0.06, rnd, 0.3);
  }
  g.blob([lung.rx * 0.1, heartY, lung.cz + lung.rz * 0.44], [0.055 * scale, 0.07 * scale, 0.05 * scale], g.n(7, 5), g.n(8, 6), chestBind, Part.organ + Organ.heart * 8, HEART, 0.08, rnd, 0.3);

  const bellyY = mix(spine[1], chest[1], 0.5);
  const belly = inner(bellyY);
  const spineBind: Bind = [B.spine, B.chest, 0.3];
  g.blob([-belly.rx * 0.34, bellyY, belly.cz + belly.rz * 0.1], [belly.rx * 0.62, 0.062 * scale, belly.rz * 0.62], g.n(6, 5), g.n(9, 7), spineBind, Part.organ + Organ.liver * 8, LIVER, 0.05, rnd, 0.3);
  g.blob([belly.rx * 0.42, bellyY - 0.008 * scale, belly.cz + belly.rz * 0.15], [belly.rx * 0.46, 0.056 * scale, belly.rz * 0.6], g.n(6, 5), g.n(8, 6), spineBind, Part.organ + Organ.stomach * 8, STOMACH, 0.08, rnd, 0.3);

  // A serpentine packed into the belly. Rows run across, and each row wanders front and back.
  const low = hips[1] - 0.005 * scale;
  const high = spine[1] + 0.03 * scale;
  const path: V3[] = [];
  const rows = 4;
  const steps = g.n(24, 14);
  for (let r = 0; r < rows; r++) {
    for (let k = 0; k <= steps; k++) {
      const u = k / steps;
      const across = (r % 2 === 0 ? u : 1 - u) * 2 - 1;
      const y = mix(high, low, (r + u * 0.8) / rows) + Math.sin(u * 13 + r) * 0.012 * scale;
      const f = inner(y);
      path.push([across * f.rx * 0.8, y, f.cz + f.rz * (0.5 + 0.28 * Math.sin(u * 17 + r * 2.1))]);
    }
  }
  g.tube(path, (_t, i) => (i === 0 || i === path.length - 1 ? 0 : 0.019 * scale), g.n(7, 5), (t): Bind => [B.spine, B.hips, 0.2 + t * 0.6], Part.gut, BOWEL);
}

/** How near two directions are, as a bump: 1 where they agree, falling off over `sigma` radians. */
const near = (n: V3, m: V3, sigma: number): number => Math.exp(-((Math.acos(Math.min(1, Math.max(-1, dot(n, m)))) / sigma) ** 2));

/** Two closed hemispheres. The medial surface flattens into a fissure. Broad folds
 * displace the silhouette and tint the grooves even when a blade bakes the pose. */
function addBrain(g: Builder, centre: V3, w: number, h: number, d: number, bind: Bind, phase: number): void {
  const rows = g.n(20, 9), cols = g.n(32, 14);
  for (const side of [-1, 1]) {
    const start = g.count, fi = g.index.length;
    for (let i = 0; i <= rows; i++) {
      const a = i * Math.PI / rows;
      const x = Math.cos(a), radial = Math.sin(a);
      for (let j = 0; j < cols; j++) {
        const b = j * Math.PI * 2 / cols;
        const y = radial * Math.cos(b), z = radial * Math.sin(b);
        const wave = Math.sin(10 * z + 3 * y + 1.7 * Math.sin(5 * y + side + phase) + 3 * x);
        const branch = Math.cos(9 * y - 2 * x + 2.2 * Math.sin(4 * z + phase));
        const cleft = 1 - smooth(0, 0.58, Math.min(Math.abs(wave), Math.abs(branch) + 0.14));
        const k = 1 - 0.105 * cleft;
        // Round laterally, almost flat on the inside, with no overlap across the midline.
        const lateral = 0.017 + 0.965 * (x > 0 ? x : -0.034 * x);
        const off: V3 = [side * lateral * w * k, y * h * k, z * d * k];
        g.vertex(add(centre, off), unit(off), bind, Part.organ + Organ.brain * 8,
          lerp(BRAIN, [0.18, 0.038, 0.045], cleft * 0.74), mul(off, -0.25));
      }
    }
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
      const a = start + i * cols + j, b = start + i * cols + (j + 1) % cols;
      if (side > 0) g.index.push(a, a + cols, b, b, a + cols, b + cols);
      else g.index.push(a, b, a + cols, b, b + cols, a + cols);
    }
    g.smooth(start, fi);
  }
}

/**
 * The skull, sculpted as one surface round a point between the ears: a brain case, a brow, two sockets sunk into it and
 * dark inside, the nose's opening, cheek bones with the hollows under them, and the upper jaw down to its teeth; then
 * the lower jaw as its own piece (a deep body round from angle to angle, a chin, a flat branch up to each ear), both
 * rows of teeth, the eyes, and a thin layer of flesh over all of it but the eyes, the nose and the teeth: a skinned
 * face shows its teeth. All of it on the head bone, so a head folded away for a stand-in (a partial head,
 * `Character.standIn`) takes it along. Fitted to the head's own skin: its top, its width and how deep it is.
 */
function addSkull(g: Builder, pos: ArrayLike<number>, owner: Uint8Array, head: V3, neck: V3, scale: number, rnd: () => number): FaceFit {
  const s = scale;
  const bind: Bind = [B.head, B.head, 0];
  const top0 = boneBox(pos, owner, B.head);
  // A high crest (especially the Warden's) is part of the skinned mesh,
  // but does not move the entire skull above the eyes.
  const yT = Math.min(top0?.max[1] ?? head[1] + 0.2 * s, head[1] + 0.226 * s) - 0.008 * s;
  // Depth from the top of the head only: a snout, a respirator or a jaw says nothing about the skull.
  const upper = boneBox(pos, owner, B.head, y => y > yT - 0.1 * s && y <= yT + 0.009 * s);
  const back = upper ? upper.min[2] : head[2] - 0.09 * s;
  const fore = Math.min(upper ? upper.max[2] : head[2] + 0.09 * s, back + 0.21 * s);
  const zc = (back + fore) * 0.5;
  const D = Math.min(Math.max((fore - back) * 0.5 - 0.007 * s, 0.08 * s), 0.096 * s);
  const W = Math.min(Math.max(top0 ? Math.min(-top0.min[0], top0.max[0]) - 0.012 * s : 0.07 * s, 0.062 * s), 0.074 * s);
  // The middle of the skull, between the ears; the eyes are a little under it and the teeth 78 mm under it.
  const C: V3 = [0, yT - 0.1 * s, zc];
  const yE = C[1] - 0.012 * s;
  const yM = C[1] - 0.078 * s;
  const zF = zc + D;
  const fromBone = g.count;
  const fromIndex = g.index.length;

  // Directions from the middle to each feature, for a 1.85 m man; they do not change with size.
  const dirTo = (x: number, y: number, z: number): V3 => unit([x, y, z]);
  const sockets = [dirTo(0.033, -0.01, 0.085), dirTo(-0.033, -0.01, 0.085)];
  const brows = [dirTo(0.034, 0.02, 0.085), dirTo(-0.034, 0.02, 0.085), dirTo(0, 0.014, 0.09)];
  const cheeks = [dirTo(0.057, -0.03, 0.058), dirTo(-0.057, -0.03, 0.058)];
  const hollows = [dirTo(0.052, -0.066, 0.04), dirTo(-0.052, -0.066, 0.04)];
  const temples = [dirTo(0.07, 0.012, 0.03), dirTo(-0.07, 0.012, 0.03)];
  const muzzle = dirTo(0, -0.068, 0.084);
  const noseAt = dirTo(0, -0.044, 0.088);
  /** The skull's surface along direction `n`: how far out, and how deep in a socket or the nose's opening (0 to 1). */
  const shape = (n: V3): { r: number; dark: number } => {
    // The face is narrower than the brain case.
    const narrow = smooth(0, 0.75, -n[1]) * smooth(-0.1, 0.6, n[2]);
    const rx = mix(W / s, 0.05, narrow), ry = n[1] > 0 ? 0.1 : 0.084, rz = D / s;
    let r = 1 / Math.sqrt((n[0] / rx) ** 2 + (n[1] / ry) ** 2 + (n[2] / rz) ** 2);
    r += 0.021 * near(n, muzzle, 0.44);
    let socket = 0;
    for (const e of sockets) socket = Math.max(socket, near(n, e, 0.235));
    r -= 0.036 * socket;
    for (const e of brows) r += 0.0095 * near(n, e, 0.16);
    const nose = n[2] > 0 ? Math.exp(-(((n[0] - noseAt[0]) / (0.09 + 0.07 * smooth(noseAt[1] + 0.1, noseAt[1] - 0.14, n[1]))) ** 2) - ((n[1] - noseAt[1]) / 0.16) ** 2) : 0;
    r -= 0.026 * nose;
    // The bridge of the nose, between the eyes and just above the opening.
    if (n[2] > 0) r += 0.007 * Math.exp(-((n[0] / 0.085) ** 2) - ((n[1] + 0.2) / 0.1) ** 2);
    for (const e of cheeks) r += 0.0125 * near(n, e, 0.19);
    for (const e of hollows) r -= 0.015 * near(n, e, 0.23);
    for (const e of temples) r -= 0.0075 * near(n, e, 0.3);
    // A flat base at the level of the teeth.
    const base = n[1] < 0 ? 0.078 / -n[1] : Infinity;
    const under = r > base ? 1 : 0;
    return { r: Math.min(r, base), dark: Math.max(smooth(0.3, 0.75, socket), smooth(0.35, 0.8, nose), under * 0.8) };
  };
  // More of the mesh faces forward, where the face is, than back.
  const rows = g.n(30, 16), cols = g.n(44, 22);
  const first = g.count;
  const fi = g.index.length;
  for (let i = 0; i <= rows; i++) {
    const th = (i / rows) * Math.PI;
    for (let j = 0; j < cols; j++) {
      const u = (j / cols) * 2 - 1;
      const ph = Math.PI * Math.sign(u) * Math.abs(u) ** 1.45;
      const n: V3 = [Math.sin(th) * Math.sin(ph), Math.cos(th), Math.sin(th) * Math.cos(ph)];
      const f = shape(n);
      const rgb: Rgb = [mix(BONE_RGB[0], SOCKET_RGB[0], f.dark), mix(BONE_RGB[1], SOCKET_RGB[1], f.dark), mix(BONE_RGB[2], SOCKET_RGB[2], f.dark)];
      g.vertex(add(C, n, f.r * s), n, bind, Part.bone, rgb);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const a = first + i * cols + j, b = first + i * cols + ((j + 1) % cols);
      g.index.push(a, a + cols, b, b, a + cols, b + cols);
    }
  }
  g.smooth(first, fi);

  // The two rows of teeth stand on arches: `u` runs -1 to 1 round the mouth from one back tooth to the other.
  const arch = (u: number, wide: number, deep: number, y: number, z0: number): V3 => {
    const a = u * 1.4;
    return [wide * Math.sin(a) / Math.sin(1.4), y, z0 - deep * (1 - Math.cos(a)) / (1 - Math.cos(1.4))];
  };
  // The front of the upper jaw at the level of its teeth, as the sculpted surface has it.
  const upZ = C[2] + shape(dirTo(0, -0.076, 0.082)).r * s * dirTo(0, -0.076, 0.082)[2] - 0.002 * s;
  /** An ellipse's radius at angle `a`: `along` at 0, `across` a quarter turn on. */
  const oval = (a: number, along: number, across: number): number => 1 / Math.sqrt((Math.cos(a) / along) ** 2 + (Math.sin(a) / across) ** 2);

  // Lower jaw. The body: a deep bar round from angle to angle, deepest and thickest at the chin, which juts.
  const jawStart = g.count;
  const jawTop = yM - 0.0185 * s;
  const jawSteps = g.n(22, 12);
  const jawW = 0.046 * s, jawD = 0.078 * s, jawZ = upZ - 0.002 * s;
  const jawH = (t: number): number => (0.0105 + 0.0035 * bell(t, 0.5, 0.2)) * s;
  const jawPath = Array.from({ length: jawSteps + 1 }, (_v, i): V3 => {
    const t = i / jawSteps;
    const p = arch(-1 + 2 * t, jawW, jawD, 0, jawZ);
    return [p[0], jawTop - jawH(t), p[2] + 0.004 * s * bell(t, 0.5, 0.12)];
  });
  g.loft(jawPath, (t, a) => oval(a, jawH(t), (0.0052 + 0.0018 * bell(t, 0.5, 0.18)) * s) * Math.min(1, Math.min(t, 1 - t) / 0.04 + 0.6), g.n(8, 5), () => bind, Part.bone, BONE_RGB, { front: [0, 1, 0] });
  for (const side of [1, -1]) {
    // The branch: a flat blade from the angle of the jaw up to the joint in front of the ear, leaning back a little.
    const angle = arch(side, jawW, jawD, jawTop - jawH(0) * 1.2, jawZ);
    const joint: V3 = [side * Math.min(0.058 * s, W - 0.004 * s), yE - 0.016 * s, angle[2] - 0.012 * s];
    g.loft(curve([add(angle, [0, -0.006 * s, 0.004 * s]), add(lerp(angle, joint, 0.45), [side * 0.002 * s, 0, 0.002 * s]), joint, add(joint, [0, 0.006 * s, -0.002 * s])], g.n(3, 2)),
      (t, a) => oval(a, (0.023 - 0.008 * t) * s, 0.0055 * s) * (t >= 1 ? 0.3 : 1), g.n(8, 5), () => bind, Part.bone, BONE_RGB, { front: [0, 0, 1] });
  }
  // Everything so far wears a thin layer of flesh.
  const boneTo = g.count;
  const indexTo = g.index.length;

  for (const side of [1, -1]) {
    // An eye in its socket, half sunk.
    const e = sockets[side > 0 ? 0 : 1]!;
    const at = add(C, e, (shape(e).r + 0.001) * s);
    g.blob(at, [0.0122 * s, 0.0122 * s, 0.0122 * s], g.n(7, 4), g.n(10, 6), bind, Part.organ + (side > 0 ? FacePart.leftEye : FacePart.rightEye) * 8, EYE, 0, rnd, 0.45, 0, n => (n[2] > 0.86 ? IRIS : EYE));
  }

  // Each crown has its own vertices even at distance. aFibre.z holds its row
  // index and aIn.y is the irregular shortening of a chipped crown.
  for (const tooth of TEETH) {
    const { lower, slot, u, dx, dz } = tooth;
    const p: V3 = [tooth.x * s, yM, upZ + tooth.z * s];
    const along = unit([dx, 0, dz]), out = unit(cross(along, [0, 1, 0]));
    const frontness = 1 - smooth(0.3, 0.7, Math.abs(u));
    const w = mix(0.0044, 0.0037, frontness) * s, d = mix(0.0042, 0.0024, frontness) * s;
    const first = g.count, fi = g.index.length;
    const root = yM + tooth.root * s, tip = yM + tooth.tip * s;
    const code = Part.tooth + (lower ? FacePart.jaw * 8 : 0);
    const vertex = (q: V3, corner: number) => {
      const loss = 0.54 + 0.22 * Math.sin(tooth.id * 7.7 + corner * 2.4);
      g.vertex(q, [0, 1, 0], bind, code, TOOTH_RGB, [0, (root - q[1]) * loss, 0], 0.5, 0, slot);
    };
    const rings = g.detail >= 1 ? [[0, 0.8], [0.55, 1], [0.93, 0.78]] as const : [[0, 0.9], [0.93, 0.85]] as const;
    for (const [t, k] of rings) {
      let corner = 0;
      for (const [ca, cb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        vertex(add(add([p[0], mix(root, tip, t), p[2]], along, ca * w * k), out, cb * d * k), corner++);
      }
    }
    const tipV = g.count;
    vertex([p[0], tip, p[2]], 4);
    for (let ring = 0; ring < rings.length - 1; ring++) {
      for (let k = 0; k < 4; k++) {
        const a = first + ring * 4 + k, b = first + ring * 4 + ((k + 1) % 4);
        if (lower) g.index.push(a, a + 4, b, b, a + 4, b + 4);
        else g.index.push(a, b, a + 4, b, b + 4, a + 4);
      }
    }
    for (let k = 0; k < 4; k++) {
      const a = tipV - 4 + k, b = tipV - 4 + ((k + 1) % 4);
      if (lower) g.index.push(a, tipV, b);
      else g.index.push(a, b, tipV);
    }
    g.smooth(first, fi);
  }

  // Flesh: over the bone, and the chewing muscle from cheek bone to jaw each side. Not in the sockets, not in the
  // nose's opening, not under the skull, not the gums at the teeth.
  const bare = (p: V3, i: number): boolean => {
    if (g.tint[i * 3]! < BONE_RGB[0] * 0.8) return false;
    return !(p[1] < yM + 0.007 * s && p[1] > jawTop - 0.004 * s && p[2] > upZ - 0.034 * s);
  };
  for (let i = jawStart; i < boneTo; i++) g.part[i]! += FacePart.jaw * 8;
  g.skinOver(fromBone, boneTo, fromIndex, indexTo, 0.0055 * s, bind, RED_MEAT, 1, bare);
  // Jaw vertices don't use limb UVs. Store the hinge displacement there so the
  // lower teeth, bone and muscle can open together without another vertex stream.
  const c = Math.cos(GAPE), sn = Math.sin(GAPE);
  for (let i = jawStart; i < g.count; i++) {
    if (g.part[i]! >> 3 !== FacePart.jaw) continue;
    const y = g.pos[i * 3 + 1]! - (yE - 0.016 * s), z = g.pos[i * 3 + 2]! - (jawZ - jawD - 0.012 * s);
    g.fibre[i * 3] = (c - 1) * y - sn * z;
    g.fibre[i * 3 + 1] = sn * y + (c - 1) * z;
  }
  // A second table under the cranial vault, inset from the same sculpt. The two
  // surfaces open at different radii. Blade sections already generate their own lining.
  if (g.detail >= 1) {
    const offset = g.count - first;
    const rings = Math.floor(rows * 0.61);
    for (let i = first; i < first + (rings + 1) * cols; i++) {
      const p: V3 = [g.pos[3 * i]!, g.pos[3 * i + 1]!, g.pos[3 * i + 2]!];
      const n = unit(sub(p, C));
      g.vertex(add(p, n, -0.0055 * s), n, bind, Part.bone + FacePart.lining * 8, [0.46, 0.26, 0.14]);
    }
    for (let i = fi; i < fi + rings * cols * 6; i++) g.index.push(g.index[i]! + offset);
  }
  for (const side of [1, -1]) {
    g.blob([side * 0.05 * s, yM - 0.006 * s, zF - 0.062 * s], [0.0105 * s, 0.03 * s, 0.02 * s], g.n(6, 4), g.n(7, 5), bind, Part.muscle, RED_MEAT, 0.05, rnd, 0.55, 0.1);
  }
  // The neck's muscle, up to the base of the skull.
  const neckR = 0.055 * s;
  sleeve(g, neck, add(head, [0, 0.06 * s, 0]), neckR, 0.02 * s, B.neck, (t, a) => 0.86 + 0.14 * Math.sin(t * Math.PI) + 0.08 * (facing(a, 0.9, 2) + facing(a, -0.9, 2)), [1, 0, 0], 0.5, false);
  addBrain(g, [0, C[1] + 0.024 * s, zc - 0.012 * s], W * 0.87, 0.066 * s, D * 0.8, bind, rnd() * 6.28);
  rnd(); // Keep subsequent limb variation independent of the change from a two-phase blob.
  const brow = boneBox(pos, owner, B.head, y => Math.abs(y - yE) < 0.025 * s);
  const mouth = boneBox(pos, owner, B.head, y => Math.abs(y - yM) < 0.036 * s);
  const eye = add(C, sockets[0]!, (shape(sockets[0]!).r + 0.001) * s);
  return { scale: s, eyeX: eye[0], eyeY: eye[1] - head[1], eyeZ: eye[2] - head[2],
    mouthY: yM - head[1], mouthZ: upZ - head[2], front: (mouth?.max[2] ?? fore) - head[2], brow: (brow?.max[2] ?? fore) - head[2] };
}

/**
 * A hand's bones, clawed, and the flesh on them: wrist bones, the four long bones of the palm, three joints a finger, a
 * thumb. The rig has no finger bones, so it is one pose for every hand, fitted to where the hand's own skin is.
 */
function addHand(g: Builder, pos: ArrayLike<number>, owner: Uint8Array, wrist: V3, bone: number, side: number, scale: number, rnd: () => number): void {
  const box = boneBox(pos, owner, bone);
  const tip: V3 = box ? [(box.min[0] + box.max[0]) * 0.5, box.min[1], (box.min[2] + box.max[2]) * 0.5 + 0.01 * scale] : add(wrist, [side * 0.03 * scale, -0.17 * scale, 0.03 * scale]);
  const L = Math.min(Math.max(len(sub(tip, wrist)), 0.14 * scale), 0.22 * scale);
  const k = L / 0.18;
  const down = unit(sub(tip, wrist));
  // Fingers curl forward and in, towards the leg.
  const curl = unit(flat([-side * 0.55, 0, 0.8], down));
  const across = unit(cross(down, curl));
  const bind: Bind = [bone, bone, 0];
  const at = (d: number, a: number, c: number): V3 => add(add(add(wrist, down, d * k), across, a * k), curl, c * k);
  const sides = g.n(5, 4);
  g.blob(at(0.018, 0, 0), [0.022 * k, 0.014 * k, 0.012 * k], g.n(6, 4), g.n(10, 5), bind, Part.bone, BONE_RGB, 0.12, rnd);
  /** A chain of bones through `joints`, with a knuckle at each. */
  const chain = (joints: readonly V3[], r: number) => {
    for (let i = 0; i + 1 < joints.length; i++) {
      const a = joints[i]!, b = joints[i + 1]!;
      const ts = g.detail >= 1 ? [0, 0.08, 0.3, 0.7, 0.92, 1] : [0, 0.12, 0.88, 1];
      g.loft(ts.map(t => lerp(a, b, t)), t => (t <= 0 || t >= 1 ? 0 : r * (0.82 + 0.55 * (bell(t, 0.04, 0.12) + bell(t, 0.96, 0.12)))) * (1 - 0.08 * i), sides, () => bind, Part.bone, BONE_RGB, { ts, front: curl });
    }
  };
  const flesh = (joints: readonly V3[], r: number) => {
    g.loft(curve(joints, g.n(2, 1)), t => (t >= 1 ? 0 : r * (1 - 0.3 * t) * Math.min(1, t / 0.05 + 0.5)), sides, () => bind, Part.muscle, RED_MEAT, { front: curl, thin: 1, core: () => r * 0.55 });
  };
  const lengths = [1, 1.08, 1, 0.82];
  for (let f = 0; f < 4; f++) {
    const off = (f - 1.5) * 0.019 * side;
    const palm = at(0.03, off * 0.55, 0);
    const knuckle = at(0.094 - 0.005 * Math.abs(f - 1.2), off, 0.004);
    const joints: V3[] = [palm, knuckle];
    let dir = down;
    let p = knuckle;
    const bends = [0.45, 0.8, 0.6];
    const seg = [0.04, 0.026, 0.02];
    for (let j = 0; j < 3; j++) {
      const c = Math.cos(bends[j]!), sn = Math.sin(bends[j]!);
      const perp = unit(flat(curl, dir));
      dir = unit(add(mul(dir, c), perp, sn));
      p = add(p, dir, seg[j]! * lengths[f]! * k);
      joints.push(p);
    }
    chain(joints, 0.0046 * k);
    flesh(joints.slice(1), 0.0088 * k);
  }
  const thumb: V3[] = [at(0.02, -0.02 * side, 0.004)];
  let td = unit(add(add(mul(down, 0.62), across, -0.5 * side), curl, 0.55));
  let tp = thumb[0]!;
  for (const [l, bend] of [[0.04, 0], [0.03, 0.4], [0.024, 0.5]] as const) {
    const perp = unit(flat(curl, td));
    td = unit(add(mul(td, Math.cos(bend)), perp, Math.sin(bend)));
    tp = add(tp, td, l * k);
    thumb.push(tp);
  }
  chain(thumb, 0.0052 * k);
  flesh(thumb, 0.0098 * k);
  // The palm.
  // The palm: a flat pad, 4 cm across the knuckles, 5 cm down the hand and 1.5 cm thick, as nearly as a blob on the
  // body's own axes can lie along the hand's.
  const pad = ([0, 1, 2] as const).map(i => (Math.abs(across[i]) * 0.04 + Math.abs(down[i]) * 0.05 + Math.abs(curl[i]) * 0.015) * k) as unknown as V3;
  g.blob(at(0.06, 0, 0.006), pad, g.n(6, 4), g.n(8, 6), bind, Part.muscle, RED_MEAT, 0.06, rnd, 0.6, 0.1);
}

/** A foot's bones and the flesh on them: heel, the bones of the arch, five long bones to the ball, toes. Fitted to the boot. */
function addFoot(g: Builder, pos: ArrayLike<number>, owner: Uint8Array, ankle: V3, bone: number, side: number, scale: number, rnd: () => number): void {
  const s = scale;
  const box = boneBox(pos, owner, bone);
  const sole = (box ? box.min[1] : ankle[1] - 0.06 * s) + 0.014 * s;
  const heelZ = (box ? box.min[2] : ankle[2] - 0.09 * s) + 0.03 * s;
  const toeZ = (box ? box.max[2] : ankle[2] + 0.19 * s) - 0.03 * s;
  const ballZ = mix(ankle[2], toeZ, 0.6);
  const x = ankle[0];
  const bind: Bind = [bone, bone, 0];
  const sides = g.n(5, 4);
  g.blob([x, ankle[1] - 0.012 * s, ankle[2]], [0.022 * s, 0.02 * s, 0.024 * s], g.n(7, 4), g.n(10, 5), bind, Part.bone, BONE_RGB, 0.08, rnd);
  g.blob([x, sole + 0.026 * s, heelZ + 0.022 * s], [0.02 * s, 0.022 * s, 0.036 * s], g.n(7, 4), g.n(10, 5), bind, Part.bone, BONE_RGB, 0.08, rnd);
  g.blob([x, sole + 0.036 * s, ankle[2] + 0.042 * s], [0.027 * s, 0.018 * s, 0.03 * s], g.n(7, 4), g.n(10, 5), bind, Part.bone, BONE_RGB, 0.1, rnd);
  for (let f = 0; f < 5; f++) {
    // The big toe is on the inside.
    const off = (f - 2) * -side;
    const big = f === 0 ? 1 : 0;
    const base: V3 = [x + off * 0.01 * s, sole + 0.034 * s, ankle[2] + 0.064 * s];
    const ball: V3 = [x + off * 0.0165 * s, sole + 0.012 * s, ballZ - Math.abs(f - 1) * 0.007 * s];
    const reach = (toeZ - ballZ) * [1, 0.95, 0.86, 0.76, 0.62][f]!;
    const mid: V3 = [ball[0] + off * 0.001 * s, sole + 0.009 * s, ball[2] + reach * 0.58];
    const end: V3 = [mid[0], sole + 0.004 * s, ball[2] + reach];
    const r = (0.0052 + 0.0022 * big) * s;
    const joints = [base, ball, mid, end];
    for (let i = 0; i + 1 < joints.length; i++) {
      const ts = g.detail >= 1 ? [0, 0.08, 0.3, 0.7, 0.92, 1] : [0, 0.12, 0.88, 1];
      g.loft(ts.map(t => lerp(joints[i]!, joints[i + 1]!, t)), t => (t <= 0 || t >= 1 ? 0 : r * (0.82 + 0.5 * (bell(t, 0.04, 0.12) + bell(t, 0.96, 0.12)))), sides, () => bind, Part.bone, BONE_RGB, { ts, front: [0, 1, 0] });
    }
    g.loft(curve([ball, mid, end], g.n(2, 1)), t => (t >= 1 ? 0 : r * 1.9 * (1 - 0.25 * t)), sides, () => bind, Part.muscle, RED_MEAT, { front: [0, 1, 0], thin: 1, core: () => r });
  }
  // The pad of the sole, and the flesh over the arch.
  g.blob([x, sole + 0.018 * s, (heelZ + toeZ) * 0.5 - 0.01 * s], [0.036 * s, 0.017 * s, (toeZ - heelZ) * 0.5 - 0.012 * s], g.n(6, 4), g.n(9, 6), bind, Part.muscle, RED_MEAT, 0.05, rnd, 0.35, 0.1);
  g.blob([x, sole + 0.044 * s, ankle[2] + 0.045 * s], [0.031 * s, 0.022 * s, 0.058 * s], g.n(6, 4), g.n(9, 6), bind, Part.muscle, RED_MEAT, 0.05, rnd, 0.4, 0.1);
}

/**
 * The inside of a humanoid.
 * @param bind Bind position of every bone, from the model, so this matches the skin exactly.
 * @param detail 1 for the nearest level of detail, 0.5 for the next: about a third of the triangles.
 */
export function buildInterior(model: LoadedModel, rig: RigDef, bind: readonly THREE.Vector3[], seed: number, detail = 1, measure: BodyMeasure = measureBody(model, rig, bind)): THREE.BufferGeometry {
  const g = new Builder(detail);
  const rnd = mulberry32(seed);
  const pos = model.attributes.position.array as Float32Array;
  const owner = dominant(model);
  const at = (b: number): V3 => [bind[b]!.x, bind[b]!.y, bind[b]!.z];
  const scale = rig.height / 1.85;

  const hips = at(B.hips);
  const spine = at(B.spine);
  const chest = at(B.chest);
  const neck = at(B.neck);
  const head = at(B.head);
  const y0 = hips[1] - 0.12 * scale;
  const y1 = neck[1] + 0.02 * scale;
  const slices = measure.slices ?? torsoSlices(pos, owner, y0, y1, 12);
  if (Gore13.solid) {
    addMasses(g, slices, y0, y1, hips, spine, chest, neck, scale);
    addWeb(g, slices, y0, y1, hips, spine, chest, neck, scale);
  } else addTrunk(g, slices, y0, y1, hips, spine, chest, neck, scale);
  addCage(g, slices, y0, y1, chest, neck, scale);
  addSpine(g, hips, chest, neck, head, slices, y0, y1, scale);
  addPelvis(g, hips, sliceAt(slices, y0, y1, hips[1]), rnd, scale);
  addOrgans(g, slices, y0, y1, chest, neck, spine, hips, rnd, scale);
  const face = addSkull(g, pos, owner, head, neck, scale, rnd);

  for (const side of [1, -1] as const) {
    const [upper, fore, hand] = side === 1 ? [B.upperArmL, B.foreArmL, B.handL] : [B.upperArmR, B.foreArmR, B.handR];
    const [thigh, shin, foot] = side === 1 ? [B.thighL, B.shinL, B.footL] : [B.thighR, B.shinR, B.footR];
    const shoulder = at(upper);
    const elbow = at(fore);
    const wrist = at(hand);
    const hip = at(thigh);
    const knee = at(shin);
    const ankle = at(foot);
    const out: V3 = [side, 0, 0];
    // Round a limb, the angle that faces away from the body's middle.
    const outA = (Math.PI / 2) * side;

    // Collar bone, breast bone to shoulder. It is what a chest wound high up finds.
    const collarFrom: V3 = [0.02 * side * scale, neck[1] - 0.04 * scale, (sliceAt(slices, y0, y1, neck[1] - 0.05 * scale).front) * CAGE_FIT];
    const collar = g.index.length, sides = g.n(6, 4);
    g.tube([collarFrom, add(collarFrom, sub(shoulder, collarFrom), 0.5), shoulder], (_t, i) => (i === 2 ? 0 : 0.009 * scale), sides, () => [B.chest, B.chest, 0], Part.bone, BONE_RGB);
    closeCageEnd(g, collar, sides);

    const armR = measure.flesh[upper]!;
    const foreR = measure.flesh[fore]!;
    const thighR = measure.flesh[thigh]!;
    const shinR = measure.flesh[shin]!;
    // Skinny bones, as thick at the middle of the shaft as the inner body before 2 Dec 2026 drew them (the owner's
    // choice): its shafts were 0.22, 0.14, 0.2, 0.24 and 0.1 of the flesh radius, and a shaft here is 0.86 of `r` at
    // its waist, so `r` is that over 0.86. The knobbed ends scale with it.
    const WAIST = 0.86;
    const humerus = armR * 0.22 / WAIST;
    const forearmBone = foreR * 0.14 / WAIST;
    const femur = thighR * 0.2 / WAIST;
    const tibia = shinR * 0.24 / WAIST;
    const fibula = shinR * 0.1 / WAIST;

    sleeve(g, shoulder, elbow, armR * 0.98, humerus, upper, upperArmForm(outA), [1, 0, 0], 0.3);
    sleeve(g, elbow, wrist, foreR * 0.98, forearmBone * 1.9, fore, foreArmForm(outA), [1, 0, 0], t => 0.45 + 0.5 * t);
    sleeve(g, hip, knee, thighR * 0.98, femur, thigh, thighForm(outA), [1, 0, 0], t => 0.12 + 0.3 * smooth(0.75, 1, t));
    sleeve(g, knee, ankle, shinR * 0.98, tibia * 1.25, shin, calfForm(outA), [1, 0, 0], (t, a) => Math.min(1, 0.3 + 0.7 * facing(a, 0) + 0.5 * smooth(0.55, 1, t)));
    // The sleeves taper to nothing at their ends, so each joint gets a mass of its own.
    g.blob(shoulder, [armR * 1.1, armR * 1.1, armR * 1.1], g.n(6, 5), g.n(8, 7), [upper, B.chest, 0.3], Part.muscle, RED_MEAT, 0.05, rnd, 0.45, 0.1);
    g.blob(elbow, [foreR * 0.95, foreR * 0.95, foreR * 0.95], g.n(6, 5), g.n(8, 7), [fore, upper, 0.5], Part.muscle, RED_MEAT, 0.05, rnd, 0.5, 0.1);
    g.blob(hip, [thighR * 1.1, thighR * 1.1, thighR * 1.1], g.n(6, 5), g.n(8, 7), [thigh, B.hips, 0.3], Part.muscle, RED_MEAT, 0.05, rnd, 0.45, 0.1);
    g.blob(knee, [shinR * 0.98, shinR * 0.98, shinR * 0.98], g.n(6, 5), g.n(8, 7), [shin, thigh, 0.5], Part.muscle, RED_MEAT, 0.05, rnd, 0.5, 0.1);

    longBone(g, shoulder, elbow, humerus, upper, { knobA: 0.95, knobB: 0.55, wideB: 0.4, side: out });
    // Two bones in the forearm, side by side: the one on the elbow's side thick at the elbow, the other thick at the wrist.
    const across: V3 = [0, 0, foreR * 0.22];
    longBone(g, add(elbow, across), add(wrist, across), forearmBone, fore, { knobA: 0.35, knobB: 1.0, bow: 0.5, bowDir: [0, 0, 1], side: out });
    longBone(g, add(elbow, across, -1), add(wrist, across, -1), forearmBone, fore, { knobA: 1.15, knobB: 0.3, bow: 0.5, bowDir: [0, 0, -1], side: out });
    longBone(g, hip, knee, femur, thigh, { knobA: 0.8, knobB: 0.9, wideB: 0.35, bow: 0.5, bowDir: [0, 0, 1], side: out });
    // Shin bone to the front, with its sharp front edge; the thin one behind it on the outside.
    const shinFront: V3 = [0, 0, shinR * 0.16];
    longBone(g, add(knee, shinFront), add(ankle, shinFront), tibia, shin, { knobA: 0.85, knobB: 0.5, wideA: 0.3, ridge: 0.3, side: out });
    longBone(g, add(knee, [side * shinR * 0.5, -0.03 * scale, -shinR * 0.28]), add(ankle, [side * shinR * 0.42, 0, -shinR * 0.16]), fibula, shin, { knobA: 0.7, knobB: 0.9, side: out });
    // Knee cap.
    g.blob(add(knee, [0, 0.008 * scale, shinR * 0.16 + tibia * 1.5]), [tibia * 1.15, tibia * 1.3, tibia * 0.6], g.n(5, 4), g.n(7, 5), [shin, thigh, 0.5], Part.bone, BONE_RGB, 0.05, rnd);

    addHand(g, pos, owner, wrist, hand, side, scale, rnd);
    addFoot(g, pos, owner, ankle, foot, side, scale, rnd);

    // Back through the elbow, forward through the knee: the way each one bursts when it goes the wrong way.
    const armAxis = unit(sub(elbow, shoulder));
    const foreAxis = unit(sub(wrist, elbow));
    const legAxis = unit(sub(knee, hip));
    const shinAxis = unit(sub(ankle, knee));
    spike(g, add(elbow, armAxis, -0.09 * scale), add(add(elbow, armAxis, 0.02 * scale), [side * 0.012 * scale, 0, -(armR + 0.05 * scale)]), armR * 0.3, upper, fore, rnd);
    spike(g, add(elbow, foreAxis, 0.08 * scale), add(add(elbow, foreAxis, 0.0), [0, 0, foreR + 0.035 * scale]), foreR * 0.22, fore, fore, rnd);
    spike(g, add(knee, legAxis, -0.1 * scale), add(add(knee, legAxis, 0.02 * scale), [side * 0.015 * scale, 0, thighR + 0.05 * scale]), thighR * 0.26, thigh, shin, rnd);
    spike(g, add(knee, shinAxis, 0.09 * scale), add(knee, [0, 0, -(shinR + 0.04 * scale)]), shinR * 0.28, shin, shin, rnd);
    // A dead shoulder or hip has no joint to bend, so the shaft comes out of the side of the limb.
    const midArm = add(shoulder, sub(elbow, shoulder), 0.55);
    spike(g, add(midArm, armAxis, 0.05 * scale), add(midArm, [side * (armR + 0.04 * scale), 0, 0.02 * scale]), armR * 0.3, upper, upper, rnd);
    const midLeg = add(hip, sub(knee, hip), 0.55);
    spike(g, add(midLeg, legAxis, 0.06 * scale), add(midLeg, [side * (thighR + 0.05 * scale), 0, 0.03 * scale]), thighR * 0.26, thigh, thigh, rnd);
  }

  const n = g.count;
  const normals = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    normals[i * 4] = Math.round(g.nor[i * 3]! * 127);
    normals[i * 4 + 1] = Math.round(g.nor[i * 3 + 1]! * 127);
    normals[i * 4 + 2] = Math.round(g.nor[i * 3 + 2]! * 127);
  }
  const weights = new Uint8Array(n * 4);
  for (let i = 0; i < n * 4; i++) weights[i] = Math.round(g.weight[i]! * 255);
  const tints = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    tints[i * 4] = Math.round(g.tint[i * 3]! * 255);
    tints[i * 4 + 1] = Math.round(g.tint[i * 3 + 1]! * 255);
    tints[i * 4 + 2] = Math.round(g.tint[i * 3 + 2]! * 255);
    tints[i * 4 + 3] = g.part[i]!;
  }
  const out = new THREE.BufferGeometry();
  out.userData.face = face;
  out.userData.cage = g.cage;
  out.setAttribute('position', new THREE.BufferAttribute(new Float32Array(g.pos), 3));
  out.setAttribute('normal', new THREE.BufferAttribute(normals, 4, true));
  out.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(g.skin), 4));
  out.setAttribute('skinWeight', new THREE.BufferAttribute(weights, 4, true));
  // Colour in rgb, and in alpha which layer this is, with the joint a dormant bone end waits for above that.
  out.setAttribute('aTint', new THREE.BufferAttribute(tints, 4));
  // Where the vertex goes when its flesh is drawn in to the bone, as an offset.
  out.setAttribute('aIn', new THREE.BufferAttribute(new Float32Array(g.inward), 3));
  // Along its muscle 0 to 1, round it in metres, and how thin the flesh is there.
  out.setAttribute('aFibre', new THREE.BufferAttribute(new Float32Array(g.fibre), 3));
  out.setIndex(n > 65535 ? new THREE.BufferAttribute(new Uint32Array(g.index), 1) : new THREE.BufferAttribute(new Uint16Array(g.index), 1));
  return out;
}
