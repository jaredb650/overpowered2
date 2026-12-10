/**
 * The head chop's geometry (the `headChop` execution; docs/notes/gore.md "The head canyon"). Pure: it runs in Node for the
 * tests, and nothing here knows about the game.
 *
 * A karate chop straight down the middle of his head does not slice it. It burrows a **canyon**: a U-shaped trench, ragged
 * on both walls, from the crown down to about the tongue, front to back. What is left above the tongue is two halves that
 * peel outward (headCanyon.ts moves them); what is below stays on his neck as the lower jaw.
 *
 * Everything is in **head space**: the head bone's own axes, metres (x his left, y up, z his front).
 *
 * From the head's own skin, baked in the pose he is in:
 *   - `plug`   the skin inside the canyon. Drawn until the hand passes it, sorted by height so a draw range takes it from
 *              the top down.
 *   - `flaps`  the two upper halves: their skin, and their insides (the canyon wall in layers: torn scalp, skull, brain,
 *              the face's meat; the roof of the mouth and its teeth underneath; splinters of skull; half a brain).
 *   - `base`   what stays: the skin below the tongue, and the floor of the canyon (tongue, lower teeth, the throat, the
 *              stem of the brain).
 */
import * as THREE from 'three';
import { blob, clamp01, fbm, mix, noise, Paint, ring, Soup, sstep, tissue, tube, loft, fan } from './stumps/kit';

export const CanyonShapeTuning = {
  /** Half the canyon's width at the crown and where its rounded bottom starts, metres on a 1.85 m body. */
  halfTop: 0.031,
  halfLow: 0.023,
  /** The U's rounded bottom starts this far above the floor. */
  round: 0.05,
  /** The floor (the tongue) this far under the crown. */
  depth: 0.185,
  /** Ragged walls: slow bites, quick tears and a few long teeth, metres. */
  bite: 0.009,
  tear: 0.0045,
  tooth: 0.012,
  /** The middle of the canyon wanders this far off his midline. */
  wander: 0.007,
  /** Times each head triangle is split in four before the cut, so the cut's edge can be ragged on a coarse head. */
  splits: 2,
} as const;

/** What the head measures, in head space. */
export interface HeadMeasure {
  /** The crown. */
  top: number;
  /** Half the head's width, and the front and back of the skull. */
  halfW: number;
  zFront: number;
  zBack: number;
  /** His height over 1.85 m. */
  s: number;
}

/** The head's skin as it was baked: head-weighted triangles only. */
export interface HeadSkin {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  color: ArrayLike<number>;
  mat: ArrayLike<number>;
  quat: ArrayLike<number>;
  uv: ArrayLike<number> | null;
  index: ArrayLike<number>;
}

/** The canyon as a shape: what is cut away, and the line between the halves and what stays. */
export class CanyonShape {
  /** The floor of the canyon, and where its rounded bottom starts. */
  readonly bottom: number;
  readonly ref: number;
  readonly zc: number;

  constructor(readonly m: HeadMeasure, readonly seed = 0) {
    this.bottom = m.top - CanyonShapeTuning.depth * m.s;
    this.ref = this.bottom + CanyonShapeTuning.round * m.s;
    this.zc = (m.zFront + m.zBack) / 2;
  }

  /** The canyon's middle line: it wanders, as a thing torn does. */
  center(y: number, z: number): number {
    const s = this.m.s;
    return fbm(y * 24 + this.seed * 3.1, z * 24, 7.3, 2) * 2 * CanyonShapeTuning.wander * s;
  }

  /** The wall's ragged offset on `side` (1 his left, -1 his right): each wall is torn its own way. */
  private ragged(y: number, z: number, side: number): number {
    const T = CanyonShapeTuning, s = this.m.s, k = this.seed + (side > 0 ? 11.7 : 47.2);
    const bite = fbm(y * 33 + k, z * 33, k * 0.5, 2) * 2 * T.bite;
    const tear = noise(y * 90, z * 90 + k, 3.7) * T.tear;
    // Teeth: here and there the wall keeps or loses a long point.
    const t = noise(y * 55 + k * 2, z * 55, 9.1);
    const tooth = Math.sign(t) * Math.max(0, Math.abs(t) - 0.38) * 1.6 * T.tooth;
    return (bite + tear + tooth) * s;
  }

  /** Half the canyon's width at height `y` on `side`; 0 at and below the floor. */
  half(y: number, z: number, side: number): number {
    const T = CanyonShapeTuning, s = this.m.s;
    if (y <= this.bottom) return 0;
    const up = clamp01((y - this.ref) / Math.max(1e-4, this.m.top - this.ref));
    let w = mix(T.halfLow, T.halfTop, up) * s;
    let round = 1;
    if (y < this.ref) {
      const d = (this.ref - y) / (this.ref - this.bottom);
      round = Math.sqrt(Math.max(0, 1 - d * d));
    }
    // The tearing dies away into the floor, so the U's bottom stays one piece.
    w = w * round + this.ragged(y, z, side) * round;
    return Math.max(0, w);
  }

  /** Under 0 inside the canyon (cut away), over 0 outside it: about a distance in metres. */
  field(x: number, y: number, z: number): number {
    const dx = x - this.center(y, z);
    const side = dx >= 0 ? 1 : -1;
    if (y <= this.bottom) return Math.max(this.bottom - y, 1e-4);
    return Math.abs(dx) - this.half(y, z, side);
  }

  /** The height of the torn line between a half and what stays, at (x, z). */
  tear(x: number, z: number): number {
    return this.bottom + (noise(x * 70 + this.seed, z * 70, 5.5) * 0.005 + noise(x * 180, z * 180 + this.seed, 1.5) * 0.002) * this.m.s;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The skin: split, cut, and handed back as geometry
// ---------------------------------------------------------------------------------------------------------------------

/** The head's skin as growing arrays: every vertex carries all the body's skin attributes. */
class Skin {
  readonly pos: number[] = [];
  readonly nor: number[] = [];
  readonly col: number[] = [];
  readonly mat: number[] = [];
  readonly quat: number[] = [];
  readonly uv: number[] = [];
  get count(): number { return this.pos.length / 3; }

  static from(src: HeadSkin): { skin: Skin; tris: number[] } {
    const skin = new Skin();
    const map = new Map<number, number>();
    const tris: number[] = [];
    for (let i = 0; i < src.index.length; i++) {
      const v = src.index[i]!;
      let to = map.get(v);
      if (to === undefined) {
        to = skin.count;
        map.set(v, to);
        for (let k = 0; k < 3; k++) { skin.pos.push(src.position[v * 3 + k]!); skin.nor.push(src.normal[v * 3 + k]!); }
        for (let k = 0; k < 4; k++) { skin.col.push(src.color[v * 4 + k]!); skin.mat.push(src.mat[v * 4 + k]!); skin.quat.push(src.quat[v * 4 + k]!); }
        skin.uv.push(src.uv ? src.uv[v * 2]! : 0, src.uv ? src.uv[v * 2 + 1]! : 0);
      }
      tris.push(to);
    }
    return { skin, tris };
  }

  /** A new vertex `t` of the way from `a` to `b`. */
  between(a: number, b: number, t: number): number {
    const i = this.count;
    for (let k = 0; k < 3; k++) this.pos.push(mix(this.pos[a * 3 + k]!, this.pos[b * 3 + k]!, t));
    let nx = mix(this.nor[a * 3]!, this.nor[b * 3]!, t), ny = mix(this.nor[a * 3 + 1]!, this.nor[b * 3 + 1]!, t), nz = mix(this.nor[a * 3 + 2]!, this.nor[b * 3 + 2]!, t);
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.nor.push(nx, ny, nz);
    const near = t < 0.5 ? a : b;
    for (let k = 0; k < 4; k++) {
      this.col.push(Math.round(mix(this.col[a * 4 + k]!, this.col[b * 4 + k]!, t)));
      // What the surface is made of is not a number to blend: the nearer end's.
      this.mat.push(this.mat[near * 4 + k]!);
    }
    const q = this.quat;
    const dot = q[a * 4]! * q[b * 4]! + q[a * 4 + 1]! * q[b * 4 + 1]! + q[a * 4 + 2]! * q[b * 4 + 2]! + q[a * 4 + 3]! * q[b * 4 + 3]!;
    const f = dot < 0 ? -1 : 1;
    let x = mix(q[a * 4]!, q[b * 4]! * f, t), y = mix(q[a * 4 + 1]!, q[b * 4 + 1]! * f, t), z = mix(q[a * 4 + 2]!, q[b * 4 + 2]! * f, t), w = mix(q[a * 4 + 3]!, q[b * 4 + 3]! * f, t);
    const ql = Math.hypot(x, y, z, w) || 1;
    x /= ql; y /= ql; z /= ql; w /= ql;
    this.quat.push(x, y, z, w);
    this.uv.push(Math.round(mix(this.uv[a * 2]!, this.uv[b * 2]!, t)), Math.round(mix(this.uv[a * 2 + 1]!, this.uv[b * 2 + 1]!, t)));
    return i;
  }

  /** Every triangle in four, through the middles of its edges. */
  split(tris: readonly number[]): number[] {
    const mids = new Map<number, number>();
    const mid = (a: number, b: number): number => {
      const key = a < b ? a * 1_000_000 + b : b * 1_000_000 + a;
      let m = mids.get(key);
      if (m === undefined) mids.set(key, (m = this.between(a, b, 0.5)));
      return m;
    };
    const out: number[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      const a = tris[i]!, b = tris[i + 1]!, c = tris[i + 2]!;
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    return out;
  }

  /**
   * The triangles cut where `value` crosses 0: those over it into `over`, those under into `under`, and the new vertices
   * along the line into `line`. Winding is kept.
   */
  cut(tris: readonly number[], value: (x: number, y: number, z: number) => number, line?: Set<number>): { over: number[]; under: number[] } {
    const known = new Map<number, number>();
    const f = (v: number): number => {
      let x = known.get(v);
      if (x === undefined) known.set(v, (x = value(this.pos[v * 3]!, this.pos[v * 3 + 1]!, this.pos[v * 3 + 2]!)));
      return x;
    };
    const crossings = new Map<number, number>();
    const cross = (a: number, b: number): number => {
      const lo = Math.min(a, b), hi = Math.max(a, b);
      const key = lo * 1_000_000 + hi;
      let v = crossings.get(key);
      if (v === undefined) {
        const fa = f(lo), fb = f(hi);
        v = this.between(lo, hi, clamp01(fa / (fa - fb || 1e-9)));
        crossings.set(key, v);
        known.set(v, 0);
        line?.add(v);
      }
      return v;
    };
    const over: number[] = [], under: number[] = [];
    const p: number[] = [], n: number[] = [];
    for (let i = 0; i < tris.length; i += 3) {
      p.length = 0;
      n.length = 0;
      for (let k = 0; k < 3; k++) {
        const a = tris[i + k]!, b = tris[i + ((k + 1) % 3)]!;
        const ina = f(a) >= 0, inb = f(b) >= 0;
        (ina ? p : n).push(a);
        if (ina !== inb) {
          const c = cross(a, b);
          p.push(c);
          n.push(c);
        }
      }
      for (let k = 2; k < p.length; k++) over.push(p[0]!, p[k - 1]!, p[k]!);
      for (let k = 2; k < n.length; k++) under.push(n[0]!, n[k - 1]!, n[k]!);
    }
    return { over, under };
  }

  /** The triangles `tris` as a geometry of their own, with the attributes the body's skin material reads. */
  geometry(tris: readonly number[]): THREE.BufferGeometry {
    const map = new Map<number, number>();
    const used: number[] = [];
    const index = tris.map(v => {
      let to = map.get(v);
      if (to === undefined) {
        map.set(v, (to = used.length));
        used.push(v);
      }
      return to;
    });
    const n = used.length;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), quat = new Float32Array(n * 4);
    const col = new Uint8Array(n * 4), mat = new Uint8Array(n * 4), uv = new Uint16Array(n * 2);
    for (let i = 0; i < n; i++) {
      const v = used[i]!;
      for (let k = 0; k < 3; k++) { pos[i * 3 + k] = this.pos[v * 3 + k]!; nor[i * 3 + k] = this.nor[v * 3 + k]!; }
      for (let k = 0; k < 4; k++) { col[i * 4 + k] = this.col[v * 4 + k]!; mat[i * 4 + k] = this.mat[v * 4 + k]!; quat[i * 4 + k] = this.quat[v * 4 + k]!; }
      uv[i * 2] = this.uv[v * 2]!;
      uv[i * 2 + 1] = this.uv[v * 2 + 1]!;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(col, 4, true));
    g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4, true));
    g.setAttribute('aSkinQuat', new THREE.BufferAttribute(quat, 4));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2, true));
    g.setIndex(index);
    return g;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The insides
// ---------------------------------------------------------------------------------------------------------------------

interface Rim { x: number; y: number; z: number; nx: number; ny: number; nz: number }

/** How far the skin reaches from the canyon's centre, by angle in the plane front-back and up (0 front, up, then back). */
export class Outline {
  static readonly BINS = 56;
  static readonly FROM = -0.75;
  static readonly TO = Math.PI + 0.75;
  readonly r = new Float64Array(Outline.BINS + 1);
  readonly x = new Float64Array(Outline.BINS + 1);

  constructor(readonly cy: number, readonly cz: number, rim: readonly Rim[], side: number, shape: CanyonShape) {
    const N = Outline.BINS, step = (Outline.TO - Outline.FROM) / N;
    const found = new Uint8Array(N + 1);
    for (const p of rim) {
      const a = this.angle(p.y, p.z);
      const r = Math.hypot(p.y - cy, p.z - cz);
      const at = (a - Outline.FROM) / step;
      for (let i = Math.max(0, Math.floor(at - 0.5)); i <= Math.min(N, Math.ceil(at + 0.5)); i++) {
        if (!found[i] || r > this.r[i]!) {
          this.r[i] = r;
          this.x[i] = p.x;
          found[i] = 1;
        }
      }
    }
    // Gaps (a hole in the skin, or none that way): from the neighbours, else the head's own size.
    const round = shape.m.halfW * 1.05;
    for (let i = 0; i <= N; i++) {
      if (found[i]) continue;
      let lo = i - 1, hi = i + 1;
      while (lo >= 0 && !found[lo]) lo--;
      while (hi <= N && !found[hi]) hi++;
      if (lo >= 0 && hi <= N) {
        const t = (i - lo) / (hi - lo);
        this.r[i] = mix(this.r[lo]!, this.r[hi]!, t);
        this.x[i] = mix(this.x[lo]!, this.x[hi]!, t);
      } else {
        const j = lo >= 0 ? lo : hi <= N ? hi : -1;
        this.r[i] = j >= 0 ? this.r[j]! : round;
        this.x[i] = j >= 0 ? this.x[j]! : side * 0.02;
      }
    }
  }

  angle(y: number, z: number): number {
    let a = Math.atan2(y - this.cy, z - this.cz);
    if (a < -Math.PI / 2) a += Math.PI * 2;
    return a;
  }
  /** The outline's radius and its edge's x at angle `a`. */
  at(a: number): { r: number; x: number } {
    const N = Outline.BINS;
    const f = clamp01((a - Outline.FROM) / (Outline.TO - Outline.FROM)) * N;
    const i = Math.min(N - 1, Math.floor(f)), t = f - i;
    return { r: mix(this.r[i]!, this.r[i + 1]!, t), x: mix(this.x[i]!, this.x[i + 1]!, t) };
  }
}

const _pt = new Paint();
const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The canyon's wall on `side` at (y, z), out to the skin's outline. */
function wallX(shape: CanyonShape, side: number, y: number, z: number): number {
  return shape.center(y, z) + side * shape.half(y, z, side);
}

/** What the wall is made of at a point, `deep` metres in from the skin. */
function wallPaint(shape: CanyonShape, p: THREE.Vector3, deep: number, out: Paint): Paint {
  const s = shape.m.s, high = (p.y - shape.bottom) / s;
  const n = noise(p.x * 160, p.y * 160, p.z * 160);
  const blot = fbm(p.x * 38, p.y * 38, p.z * 38, 3);
  const d = deep / s + noise(p.y * 120, p.z * 120, 2.2) * 0.0022;
  if (d < 0.0045) return tissue.muscle(out, 0.75 + n * 0.25).blood(0.55 + blot * 0.35, 0.1);
  if (d < 0.0068 && blot > -0.05) return tissue.fat(out, 0.6 + n * 0.3).stain(0.45 + blot * 0.5);
  if (high > 0.062) {
    // The skull: hard bone, the red spongy layer through its middle, hard bone again; then the brain.
    // Kept pale: the ring of skull is what says "this was his head".
    if (d < 0.0098) return tissue.bone(out, 1).stain(0.1 + Math.max(0, blot) * 0.7);
    if (d < 0.0125) return tissue.sponge(out, 0.55 + n * 0.4).stain(0.2 + blot * 0.4);
    if (d < 0.016) return tissue.bone(out, 0.95).stain(0.18 + Math.max(0, blot) * 0.8);
    if (d < 0.0185) return tissue.blood(out, 0.55);
    // The bowl the brain sat in: dark membrane with veins over it, the skull's pale inner face showing through in patches,
    // and what is left of the brain smeared on it.
    const smear = fbm(p.x * 70 + 5, p.y * 70, p.z * 70, 3);
    if (smear > 0.34) return tissue.brain(out, 0.55 + n * 0.3).blood(0.5 + n * 0.3, 0.15);
    if (blot > 0.12) return tissue.bone(out, 0.65 + n * 0.2).stain(0.62 + blot * 0.5);
    if (Math.abs(noise(p.y * 85, p.z * 85, 6.1)) < 0.09) return tissue.vein(out, 0.9).blood(0.35);
    return tissue.muscle(out, 0.15 + blot * 0.4).blood(0.72, 0.5 + n * 0.2);
  }
  if (high > 0.048) {
    // The floor of the skull: a shelf of bone, with the sinuses dark under it.
    return blot > -0.1 ? tissue.bone(out, 0.7 + n * 0.2).stain(0.55 + blot * 0.6) : tissue.lumen(out);
  }
  // The face and mouth: torn meat, with the hollows of the nose and mouth dark in it.
  if (fbm(p.y * 60, p.z * 60, 4.4, 2) > 0.2) return tissue.lumen(out).blood(0.35, 0.8);
  tissue.muscle(out, 0.55 + blot * 0.5);
  return out.blood(clamp01(0.25 + blot), 0.25 + n * 0.2);
}

/** The torn face of the canyon on one side, from the floor out to the skin's outline. */
function buildWall(s: Soup, shape: CanyonShape, side: number, outline: Outline): void {
  const k = shape.m.s;
  const cols = 62, rows = 20;
  const ids: number[][] = [];
  const p = v3(0, 0, 0);
  for (let i = 0; i <= cols; i++) {
    const a = mix(Outline.FROM, Outline.TO, i / cols);
    const edge = outline.at(a);
    const col: number[] = [];
    for (let j = 0; j <= rows; j++) {
      // Rows crowd toward the skin, where the layers are thin.
      const v = 1 - (1 - j / rows) ** 1.7;
      const r = edge.r * v;
      const z = outline.cz + Math.cos(a) * r;
      let y = outline.cy + Math.sin(a) * r;
      y = Math.max(y, shape.tear(wallX(shape, side, Math.max(y, shape.bottom + 0.004), z), z));
      const deep = Math.max(0, edge.r - r);
      const high = (y - shape.bottom) / k;
      const seal = sstep(0.9, 1, v);
      // Relief into the canyon (+) or back into the half (-).
      let rel = fbm(y * 55 + side * 7, z * 55, 1.3, 3) * 0.011 + noise(y * 135, z * 135 + side * 3, 8.8) * 0.0028;
      const d = deep / k;
      if (high > 0.062 && d > 0.0068 && d < 0.0155) rel += 0.0022 + Math.max(0, noise(y * 160, z * 160, side * 4)) * 0.006;
      else if (high > 0.062 && d >= 0.0185) rel = rel * 0.35 - 0.017 * sstep(0.0185, 0.036, d);
      else if (high < 0.048) rel -= 0.004 + Math.max(0, fbm(y * 60, z * 60, 4.4, 2)) * 0.012;
      let x = wallX(shape, side, y, z) - side * rel * k * (1 - seal);
      x = mix(x, edge.x, seal);
      p.set(x, y, z);
      col.push(s.add(p, wallPaint(shape, p, deep, _pt)));
    }
    ids.push(col);
  }
  // The wall looks into the canyon: toward -x on his left half, +x on his right.
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = ids[i]![j]!, b = ids[i + 1]![j]!, c = ids[i + 1]![j + 1]!, d = ids[i]![j + 1]!;
      if (side > 0) s.quad(a, d, c, b);
      else s.quad(a, b, c, d);
    }
  }
}

/** Splinters of skull standing into the canyon off the bone's broken edge. */
function buildShards(s: Soup, shape: CanyonShape, side: number, outline: Outline, rnd: () => number): void {
  const k = shape.m.s;
  for (let i = 0; i < 11; i++) {
    const a = mix(0.3, Math.PI - 0.25, (i + rnd() * 0.8) / 11);
    const edge = outline.at(a);
    const r = edge.r - (0.0095 + rnd() * 0.005) * k;
    const z = outline.cz + Math.cos(a) * r, y = outline.cy + Math.sin(a) * r;
    if (y < shape.bottom + 0.065 * k) continue;
    const base = v3(wallX(shape, side, y, z) + side * 0.003 * k, y, z);
    const len = (0.009 + rnd() * rnd() * 0.022) * k;
    const tip = base.clone().add(v3(-side * len, (rnd() - 0.35) * len * 1.1, (rnd() - 0.5) * len * 1.1));
    const mid = base.clone().lerp(tip, 0.5).add(v3((rnd() - 0.5) * 0.004, (rnd() - 0.5) * 0.004, (rnd() - 0.5) * 0.004));
    const w = (0.0028 + rnd() * 0.0025) * k;
    tube(s, [base, mid, tip], j => (j === 0 ? w : j === 1 ? w * 0.6 : w * 0.06), (p, out, j) =>
      tissue.bone(out, 0.85 + 0.15 * noise(p.x * 200, p.y * 200, p.z * 200)).stain(j === 0 ? 0.85 : 0.25 + rnd() * 0.35),
      { sides: 4, squash: 0.45, start: 'open', end: 'round' });
  }
}

/** Half a brain, mashed and torn, bulging out of the broken skull on one side. Returns where it sits. */
function buildBrain(s: Soup, shape: CanyonShape, side: number, outline: Outline): THREE.Vector3 {
  const k = shape.m.s;
  const c = v3(0, shape.bottom + 0.118 * k, shape.zc - 0.006 * k);
  c.x = shape.center(c.y, c.z) + side * (shape.half(c.y, c.z, side) + 0.004 * k);
  blob(s, 30, 20, (d, out) => {
    // Torn and slumped, not an egg: big lobes, folds, and a ragged side where it parted from the other half.
    const lump = 1 + 0.42 * fbm(d.x * 3.4 + side, d.y * 3.4, d.z * 3.4, 3) + 0.14 * noise(d.x * 9, d.y * 9, d.z * 9)
      - 0.2 * Math.max(0, 1 - Math.abs(noise(d.x * 5.5 + side * 2, d.y * 5.5, d.z * 5.5)) * 4);
    // Bulging into the canyon, flat against the half's own side.
    const into = d.x * side < 0 ? 0.017 : 0.007;
    out.set(c.x + d.x * into * k * lump, c.y + d.y * 0.04 * k * lump, c.z + d.z * 0.056 * k * lump);
    // Never past the inside of the skull.
    const a = outline.angle(out.y, out.z);
    const max = outline.at(a).r - 0.017 * k;
    const r = Math.hypot(out.y - outline.cy, out.z - outline.cz);
    if (r > max && r > 1e-4) {
      out.y = outline.cy + (out.y - outline.cy) * (max / r);
      out.z = outline.cz + (out.z - outline.cz) * (max / r);
    }
  }, (p, out) => {
    const blot = fbm(p.x * 45, p.y * 45, p.z * 45, 3);
    tissue.brain(out, 0.7 + blot * 0.5);
    return blot > 0.02 ? out.blood(clamp01((blot - 0.02) * 2.6), 0.1) : out.stain(0.34);
  });
  return c;
}

/** A tooth from `root` toward `tip`: a short tapered stub, some of them snapped. */
function tooth(s: Soup, root: THREE.Vector3, tip: THREE.Vector3, w: number, broken: boolean): void {
  const end = broken ? root.clone().lerp(tip, 0.55) : tip;
  const mid = root.clone().lerp(end, 0.55);
  tube(s, [root, mid, end], j => (j === 0 ? w * 0.9 : j === 1 ? w : w * (broken ? 0.75 : 0.5)), (p, out, j) =>
    tissue.tooth(out, 0.85 + 0.15 * noise(p.x * 300, p.y * 300, p.z * 300)).stain(j === 0 ? 0.8 : 0.22),
    { sides: 5, squash: 0.7, start: 'open', end: 'round' });
}

/** The line of the torn edge by depth: how far out the skin reaches at each z, on each side (x > 0 and x < 0). */
export class TearLine {
  static readonly BINS = 20;
  readonly zFrom: number;
  readonly zTo: number;
  private readonly out = new Float64Array(TearLine.BINS + 1);

  constructor(points: readonly { x: number; z: number }[], side: number, fallback: number, shape: CanyonShape) {
    let lo = Infinity, hi = -Infinity;
    for (const p of points) {
      if (p.x * side < 0) continue;
      lo = Math.min(lo, p.z);
      hi = Math.max(hi, p.z);
    }
    if (!(hi > lo)) {
      lo = shape.m.zBack;
      hi = shape.m.zFront;
    }
    this.zFrom = lo;
    this.zTo = hi;
    const N = TearLine.BINS, step = (hi - lo) / N;
    for (const p of points) {
      if (p.x * side < 0) continue;
      const at = (p.z - lo) / step;
      for (let i = Math.max(0, Math.floor(at - 0.7)); i <= Math.min(N, Math.ceil(at + 0.7)); i++) {
        this.out[i] = Math.max(this.out[i]!, p.x * side);
      }
    }
    for (let i = 0; i <= N; i++) if (this.out[i]! <= 0) this.out[i] = i > 0 && this.out[i - 1]! > 0 ? this.out[i - 1]! : fallback;
  }

  /** Metres out from the midline the skin reaches at `z`. */
  at(z: number): number {
    const N = TearLine.BINS;
    const f = clamp01((z - this.zFrom) / Math.max(1e-4, this.zTo - this.zFrom)) * N;
    const i = Math.min(N - 1, Math.floor(f));
    return mix(this.out[i]!, this.out[i + 1]!, f - i);
  }
}

/** The underside of a half: the roof of the mouth, the upper teeth, and torn meat round to the skin. */
function buildUnderside(s: Soup, shape: CanyonShape, side: number, line: TearLine, rnd: () => number): void {
  const k = shape.m.s;
  const cols = 22, rows = 9;
  const ids: number[][] = [];
  const p = v3(0, 0, 0);
  const mouthZ = line.zTo - 0.03 * k;
  for (let i = 0; i <= cols; i++) {
    const z = mix(line.zFrom, line.zTo, i / cols);
    const outer = line.at(z);
    const col: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const inner = Math.max(0.001, side * shape.center(shape.bottom + 0.004, z) + 0.001);
      const x = side * mix(Math.min(inner, outer), outer, t);
      const edge = sstep(0.85, 1, t);
      const relief = (fbm(x * 70, z * 70, 6.6 + side, 3) * 0.008 - 0.002) * k * (1 - edge);
      p.set(x, shape.tear(x, z) + 0.0008 + relief, z);
      const blot = fbm(p.x * 55, p.y * 55, p.z * 55, 3);
      const mouth = z > mouthZ - 0.045 * k && t < 0.6;
      if (t > 0.84) tissue.muscle(_pt, 0.7).blood(0.6 + blot * 0.3, 0.1);
      else if (t > 0.68) tissue.bone(_pt, 0.85).stain(0.45 + blot * 0.6);
      else if (mouth) tissue.gum(_pt, 0.55 + 0.35 * Math.sin(z * 520)).blood(clamp01(blot * 1.6), 0.15);
      else tissue.muscle(_pt, 0.5 + blot * 0.4).blood(clamp01(0.3 + blot), 0.35);
      col.push(s.add(p, _pt));
    }
    ids.push(col);
  }
  // It looks down.
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = ids[i]![j]!, b = ids[i + 1]![j]!, c = ids[i + 1]![j + 1]!, d = ids[i]![j + 1]!;
      if (side > 0) s.quad(a, d, c, b);
      else s.quad(a, b, c, d);
    }
  }
  // Upper teeth, hanging from this side's half of the arch.
  for (let i = 0; i < 6; i++) {
    const u = (i + 0.5) / 6;
    const x = side * (0.004 + 0.027 * Math.sin(u * 1.45)) * k;
    const z = mouthZ - 0.03 * k * (1 - Math.cos(u * 1.45)) / (1 - Math.cos(1.45));
    const root = v3(x, shape.tear(x, z) + 0.002 * k, z);
    tooth(s, root, v3(x * 1.03, root.y - (0.012 - 0.002 * u) * k, z + 0.001 * k), (0.0032 + 0.0006 * u) * k, rnd() < 0.22);
  }
}

/** The floor of the canyon, on his lower jaw: the tongue split down its middle, the lower teeth, the throat, the brain's stem. */
function buildFloor(s: Soup, shape: CanyonShape, left: TearLine, right: TearLine, rnd: () => number): void {
  const k = shape.m.s;
  const zFrom = Math.max(left.zFrom, right.zFrom), zTo = Math.min(left.zTo, right.zTo);
  const cols = 32, rows = 22;
  const ids: number[][] = [];
  const p = v3(0, 0, 0);
  const mouthZ = zTo - 0.03 * k;
  const throat = v3(0, 0, shape.zc - 0.002 * k);
  for (let i = 0; i <= cols; i++) {
    const z = mix(zFrom, zTo, i / cols);
    const col: number[] = [];
    for (let j = 0; j <= rows; j++) {
      const t = (j / rows) * 2 - 1;
      const outer = t < 0 ? right.at(z) : left.at(z);
      const x = t * outer;
      const edge = sstep(0.85, 1, Math.abs(t));
      // The bowl of the U, rising to the skin at the sides.
      const bowl = -0.011 * Math.exp(-((x / (0.028 * k)) ** 2));
      // The tongue: a long soft ridge down the middle of the mouth, split by the chop.
      const along = sstep(shape.zc - 0.004 * k, shape.zc + 0.022 * k, z) * (1 - sstep(mouthZ - 0.012 * k, mouthZ + 0.002 * k, z));
      const across = Math.exp(-((x / (0.019 * k)) ** 4));
      const split = Math.exp(-((x / (0.0036 * k)) ** 2));
      const tongue = along * across * (0.012 - 0.008 * split);
      // The throat: a dark hole down at the back.
      const hole = Math.exp(-(((x / (0.016 * k)) ** 2) + (((z - throat.z) / (0.016 * k)) ** 2)));
      const relief = fbm(x * 75, z * 75, 2.9, 3) * 0.007;
      const y = shape.tear(x, z) - 0.0008 + (bowl + tongue - 0.016 * hole + relief * (1 - along * across)) * k * (1 - edge);
      p.set(x, y, z);
      const blot = fbm(p.x * 55, p.y * 55, p.z * 55, 3);
      if (hole > 0.45) tissue.lumen(_pt);
      else if (along * across > 0.4) tissue.tongue(_pt, 0.55 + blot * 0.4).blood(clamp01(split * 0.9 + blot * 0.9), 0.2);
      else if (Math.abs(t) > 0.86) tissue.muscle(_pt, 0.7).blood(0.6 + blot * 0.3, 0.1);
      else if (Math.abs(t) > 0.72) tissue.bone(_pt, 0.85).stain(0.5 + blot * 0.6);
      else if (z > mouthZ - 0.05 * k) tissue.gum(_pt, 0.5 + blot * 0.4).blood(clamp01(0.2 + blot), 0.2);
      else tissue.muscle(_pt, 0.45 + blot * 0.5).blood(clamp01(0.35 + blot), 0.3 + blot * 0.4);
      col.push(s.add(p, _pt));
    }
    ids.push(col);
  }
  // It looks up.
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const a = ids[i]![j]!, b = ids[i + 1]![j]!, c = ids[i + 1]![j + 1]!, d = ids[i]![j + 1]!;
      s.quad(a, b, c, d);
    }
  }
  // Lower teeth round the front.
  for (let i = 0; i < 12; i++) {
    const u = -1 + (2 * (i + 0.5)) / 12;
    const x = 0.029 * k * Math.sin(u * 1.45);
    const z = mouthZ - 0.004 * k - 0.028 * k * (1 - Math.cos(u * 1.45)) / (1 - Math.cos(1.45));
    const root = v3(x, shape.tear(x, z) - 0.002 * k, z);
    tooth(s, root, v3(x * 0.98, root.y + (0.0125 + rnd() * 0.002) * k, z - 0.0005), 0.0033 * k, rnd() < 0.18);
  }
  // The stem of the brain, torn off short, and the top of the spine's cord, standing at the back.
  const stem = v3(0, shape.bottom - 0.01 * k, shape.zc - 0.032 * k);
  const rings: THREE.Vector3[][] = [];
  for (let i = 0; i <= 4; i++) {
    const t = i / 4;
    const at = stem.clone().add(v3(0.002 * Math.sin(t * 3), t * 0.034 * k, t * 0.006 * k));
    rings.push(ring(at, v3(0, 1, 0), v3(1, 0, 0), 10, (a) => (0.0095 - 0.0035 * t + 0.0022 * noise(a * 3, t * 5, 2)) * k));
  }
  const stemIds = loft(s, rings, (pp, out) => tissue.cord(out, 0.85 + 0.15 * noise(pp.x * 200, pp.y * 200, pp.z * 200)).stain(0.4));
  fan(s, stemIds[stemIds.length - 1]!, rings[rings.length - 1]![0]!.clone().lerp(rings[rings.length - 1]![5]!, 0.5).add(v3(0, 0.004, 0)), tissue.brain(_pt, 0.4).blood(0.5), true);
}

/** The torn skin along the canyon's edge: a ragged red lip laid over the cut so no clean line shows. */
function buildLip(s: Soup, shape: CanyonShape, side: number, rim: readonly Rim[], outline: Outline, rnd: () => number): void {
  const k = shape.m.s;
  const sorted = rim
    .map(p => ({ p, a: outline.angle(p.y, p.z), r: Math.hypot(p.y - outline.cy, p.z - outline.cz) }))
    .filter(e => e.r >= outline.at(e.a).r * 0.88)
    .sort((u, v) => u.a - v.a);
  const line: Rim[] = [];
  for (const e of sorted) {
    const last = line[line.length - 1];
    if (!last || Math.hypot(e.p.x - last.x, e.p.y - last.y, e.p.z - last.z) > 0.0055 * k) line.push(e.p);
  }
  let prev: number[] | null = null;
  let before: Rim | null = null;
  const q = v3(0, 0, 0), n = v3(0, 0, 0), away = v3(0, 0, 0);
  for (const p of line) {
    n.set(p.nx, p.ny, p.nz).normalize();
    // Over the skin, away from the canyon.
    away.set(side, 0, 0).addScaledVector(n, -side * n.x);
    if (away.lengthSq() < 1e-4) away.set(side, 0, 0);
    away.normalize();
    const wide = (0.0035 + Math.max(0, fbm(p.y * 95, p.z * 95, side * 5, 2) + 0.35) * 0.016) * k;
    const ids: number[] = [];
    // Down into the canyon, over the edge, and out over the skin to a ragged end.
    q.set(p.x - side * 0.0015 * k, p.y, p.z).addScaledVector(n, -0.006 * k);
    ids.push(s.add(q, tissue.muscle(_pt, 0.4).blood(0.8, 0.45)));
    q.set(p.x, p.y, p.z).addScaledVector(n, 0.0024 * k).addScaledVector(away, -0.001 * k);
    ids.push(s.add(q, tissue.muscle(_pt, 0.85 + rnd() * 0.15).blood(0.55, 0.05)));
    q.set(p.x, p.y, p.z).addScaledVector(away, wide).addScaledVector(n, 0.0011 * k);
    ids.push(s.add(q, tissue.blood(_pt, 0.3 + rnd() * 0.4)));
    if (prev && before && Math.hypot(p.x - before.x, p.y - before.y, p.z - before.z) < 0.03 * k) {
      for (let j = 0; j < ids.length - 1; j++) {
        // Both ways round: the lip is a thin thing, seen from inside the canyon and from outside.
        s.quad(prev[j]!, prev[j + 1]!, ids[j + 1]!, ids[j]!);
        s.quad(prev[j]!, ids[j]!, ids[j + 1]!, prev[j + 1]!);
      }
    }
    prev = ids;
    before = p;
  }
}

// ---------------------------------------------------------------------------------------------------------------------
// The whole head
// ---------------------------------------------------------------------------------------------------------------------

export interface FlapGeometry {
  /** 1: his left half (+x). -1: his right. */
  side: 1 | -1;
  skin: THREE.BufferGeometry;
  meat: THREE.BufferGeometry;
  /** Half his brain, in the half's skull until it slides out. */
  brain: THREE.BufferGeometry;
  /** Where the brain sits, at rest. */
  brainAt: THREE.Vector3;
  /** The first vertex of `meat` that is the torn lip over the skin: the rest of `meat` is inside him. */
  lipFrom: number;
  /** Metres out from the midline of the line it folds on, at the back of the head and at the front. */
  pivotBack: number;
  pivotFront: number;
}

export interface CanyonGeometry {
  shape: CanyonShape;
  base: THREE.BufferGeometry;
  floor: THREE.BufferGeometry;
  plug: THREE.BufferGeometry;
  /** The plug's triangles' heights, in the order of its index: lowest first. */
  plugHeights: Float32Array;
  flaps: [FlapGeometry, FlapGeometry];
  /** Points across the canyon, (y, z), where strands of flesh still join the halves. */
  strands: readonly { y: number; z: number }[];
  /** The head's coarse triangles outside the canyon, for the far batch. */
  proxy: THREE.BufferGeometry;
}

/** A small seeded generator, so a head cut the same way is the same head. */
export function seeded(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cuts the baked head into the canyon's pieces and builds its insides, all at once. */
export function buildCanyon(src: HeadSkin, measure: HeadMeasure, seed = 1): CanyonGeometry {
  const steps = canyonSteps(src, measure, seed);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** The same, a piece at a time (some milliseconds each): the game takes one a frame ahead of the blow. */
export function* canyonSteps(src: HeadSkin, measure: HeadMeasure, seed = 1): Generator<void, CanyonGeometry, void> {
  const shape = new CanyonShape(measure, seed);
  const rnd = seeded(seed);
  const { skin, tris } = Skin.from(src);
  let fine = tris;
  for (let i = 0; i < CanyonShapeTuning.splits; i++) fine = skin.split(fine);
  yield;

  const rimLine = new Set<number>();
  const cut = skin.cut(fine, (x, y, z) => shape.field(x, y, z), rimLine);
  const tearLine = new Set<number>();
  yield;
  const level = skin.cut(cut.over, (x, y, z) => y - shape.tear(x, z), tearLine);
  const base = level.under;
  const left: number[] = [], right: number[] = [];
  for (let i = 0; i < level.over.length; i += 3) {
    const a = level.over[i]!, b = level.over[i + 1]!, c = level.over[i + 2]!;
    const x = (skin.pos[a * 3]! + skin.pos[b * 3]! + skin.pos[c * 3]!) / 3;
    const y = (skin.pos[a * 3 + 1]! + skin.pos[b * 3 + 1]! + skin.pos[c * 3 + 1]!) / 3;
    const z = (skin.pos[a * 3 + 2]! + skin.pos[b * 3 + 2]! + skin.pos[c * 3 + 2]!) / 3;
    (x >= shape.center(y, z) ? left : right).push(a, b, c);
  }

  // The plug, its triangles in order of height: a draw range over it takes it away from the top down.
  const plugTris: { y: number; at: number }[] = [];
  for (let i = 0; i < cut.under.length; i += 3) {
    const y = (skin.pos[cut.under[i]! * 3 + 1]! + skin.pos[cut.under[i + 1]! * 3 + 1]! + skin.pos[cut.under[i + 2]! * 3 + 1]!) / 3;
    plugTris.push({ y, at: i });
  }
  plugTris.sort((a, b) => a.y - b.y);
  const sortedPlug: number[] = [];
  const plugHeights = new Float32Array(plugTris.length);
  plugTris.forEach((t, i) => {
    sortedPlug.push(cut.under[t.at]!, cut.under[t.at + 1]!, cut.under[t.at + 2]!);
    plugHeights[i] = t.y;
  });

  const rimOf = (side: number): Rim[] => {
    const out: Rim[] = [];
    for (const v of rimLine) {
      const x = skin.pos[v * 3]!, y = skin.pos[v * 3 + 1]!, z = skin.pos[v * 3 + 2]!;
      if ((x - shape.center(y, z)) * side < 0 || y < shape.bottom) continue;
      out.push({ x, y, z, nx: skin.nor[v * 3]!, ny: skin.nor[v * 3 + 1]!, nz: skin.nor[v * 3 + 2]! });
    }
    return out;
  };
  const tearPoints = [...tearLine].map(v => ({ x: skin.pos[v * 3]!, z: skin.pos[v * 3 + 2]! }));
  const lineL = new TearLine(tearPoints, 1, measure.halfW * 0.9, shape);
  const lineR = new TearLine(tearPoints, -1, measure.halfW * 0.9, shape);

  const flap = (side: 1 | -1, list: number[], line: TearLine): FlapGeometry => {
    const rim = rimOf(side);
    const outline = new Outline(shape.bottom + 0.03 * measure.s, shape.zc, rim, side, shape);
    const meat = new Soup();
    buildWall(meat, shape, side, outline);
    const brain = new Soup();
    const brainAt = buildBrain(brain, shape, side, outline);
    buildShards(meat, shape, side, outline, rnd);
    buildUnderside(meat, shape, side, line, rnd);
    const lipFrom = meat.vertices;
    buildLip(meat, shape, side, rim, outline, rnd);
    const rested = (g: THREE.BufferGeometry): THREE.BufferGeometry =>
      g.setAttribute('aRest', new THREE.BufferAttribute((g.getAttribute('position').array as Float32Array).slice(), 3));
    const mid = shape.zc;
    // The fold is just inside the skin of the jaw: the half's outer edge stays put and its inside lifts away.
    const reach = (from: number, to: number): number => {
      let sum = 0;
      for (let i = 0; i <= 6; i++) sum += line.at(mix(from, to, i / 6));
      return (sum / 7) * 0.8;
    };
    return {
      side, skin: skin.geometry(list), meat: rested(meat.geometry()), brain: rested(brain.geometry()), brainAt, lipFrom,
      pivotBack: reach(line.zFrom, mid), pivotFront: reach(mid, line.zTo),
    };
  };

  yield;
  const flapL = flap(1, left, lineL);
  yield;
  const flapR = flap(-1, right, lineR);
  yield;
  const floor = new Soup();
  buildFloor(floor, shape, lineL, lineR, rnd);
  const floorGeo = floor.geometry();
  floorGeo.setAttribute('aRest', new THREE.BufferAttribute((floorGeo.getAttribute('position').array as Float32Array).slice(), 3));

  // The far batch's coarse stand-in: the head's own triangles, less those in the canyon.
  const coarse = Skin.from(src);
  const proxyTris: number[] = [];
  for (let i = 0; i < coarse.tris.length; i += 3) {
    let x = 0, y = 0, z = 0;
    for (let k = 0; k < 3; k++) {
      const v = coarse.tris[i + k]!;
      x += coarse.skin.pos[v * 3]! / 3; y += coarse.skin.pos[v * 3 + 1]! / 3; z += coarse.skin.pos[v * 3 + 2]! / 3;
    }
    if (shape.field(x, y, z) >= 0) proxyTris.push(coarse.tris[i]!, coarse.tris[i + 1]!, coarse.tris[i + 2]!);
  }

  const strands: { y: number; z: number }[] = [];
  for (let i = 0; i < 7; i++) {
    strands.push({
      y: shape.bottom + (0.012 + 0.1 * ((i * 0.618) % 1)) * measure.s,
      z: shape.zc + (-0.055 + 0.11 * ((i * 0.382 + 0.2) % 1)) * measure.s,
    });
  }

  return {
    shape,
    base: skin.geometry(base),
    floor: floorGeo,
    plug: skin.geometry(sortedPlug),
    plugHeights,
    flaps: [flapL, flapR],
    strands,
    proxy: coarse.skin.geometry(proxyTris),
  };
}
