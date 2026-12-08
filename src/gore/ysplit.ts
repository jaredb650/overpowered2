/**
 * The head split in a Y from the throat up (execution `katanaYSplit`, single player only).
 *
 * His own head is baked as he stands (skin and everything worn on it, the helmet and its visor), cut down his middle, and
 * the two halves are mounted where the head was, each on a hinge at his throat: leaned out to its side and turned so its
 * cut face looks to the front. The faces are painted here (scalp, skull, brain, the nose and mouth, the neck's bones), and
 * a stump closes the neck under them. The whole thing stands in for the head bone (`CharacterInstance.standIn`), so it
 * rides him on his feet, on his knees and as a ragdoll, and is gone when the body goes back to the pool.
 *
 * The halves are drawn, not simulated: whoever made them opens them (`HeadSplit.open`) and they stay as left.
 * Built once a split, never in a frame.
 */
import * as THREE from 'three';
import type { CharacterInstance, HeadSplit, HeadSplitOptions } from '../core/contracts';
import { HumanoidBone as HB } from '../characters/rig';
import { burnTint } from './fire';

export const YSplitTuning = {
  /**
   * Each half at full opening: radians it is first turned about its own upright so its cut face looks to his front, then
   * leaned out to its side from the hinge. In that order the lean never turns the face away from the front.
   */
  turn: (36 * Math.PI) / 180,
  lean: (41 * Math.PI) / 180,
  /**
   * Each half's hinge, metres on a 1.85 m man: out from his middle, and up from the head joint (negative: under it, at
   * the throat). `spread`: how far the two halves also slide apart there as they open.
   */
  hinge: { out: 0.018, up: -0.05 },
  spread: 0.024,
  /** Everything of the head under this (metres over the head joint) stays with the neck. */
  floor: -0.075,
  /**
   * The painted face of a cut stops this far over the head joint: the top of a skull. A crest or a tall hood over it is
   * only its shell (the Warden's would otherwise be painted as a foot of brain).
   */
  crown: 0.232,
  /** Points round the outline of a cut face, and rings from its middle to its edge. */
  around: 96,
  rings: 22,
  /**
   * The throat opened round the blade in the pause: where on the neck bone (up and forward, metres on a 1.85 m man), and
   * its half width and half height wide open.
   */
  gash: { up: 0.014, forward: 0.088, x: 0.062, y: 0.029 },
  /** The neck's cut top under the halves: half width and half depth, metres, and how far over the head joint. */
  stump: { x: 0.052, z: 0.058, up: -0.034, forward: -0.004 },
  /** Splits kept at once. Past it one off its body is freed first, else the oldest. */
  max: 12,
  /**
   * The sinews that stretch across the gap as it opens: where each starts on the cut faces (metres up from the head joint,
   * forward), its radius, and the gap at which it parts.
   */
  strands: [
    { y: -0.026, z: 0.052, r: 0.0042, parts: 0.2 },
    { y: -0.004, z: 0.012, r: 0.0052, parts: 0.24 },
    { y: 0.03, z: 0.07, r: 0.003, parts: 0.15 },
    { y: 0.034, z: -0.03, r: 0.0036, parts: 0.17 },
    { y: 0.075, z: 0.02, r: 0.0022, parts: 0.12 },
    { y: -0.03, z: -0.02, r: 0.004, parts: 0.26 },
  ],
} as const;

/** What `splitHead` needs of gore: the slices' own wet cut-face material. */
export interface YSplitDeps {
  readonly flesh: THREE.Material;
  readonly time: number;
}

const IDENTITY = new THREE.Matrix4();
const _tint = new THREE.Color();
const _v = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _d = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _inv = new THREE.Matrix4();
const _m = new THREE.Matrix4();
const _n = new THREE.Matrix3();
const UP = new THREE.Vector3(0, 1, 0);
const FRONT = new THREE.Vector3(0, 0, 1);

// ---------------------------------------------------------------------------------------------------------------------
// Triangles cut by his middle plane (x = 0 in the head bone's frame)
// ---------------------------------------------------------------------------------------------------------------------

interface Attr { name: string; size: number; array: ArrayLike<number>; ctor: new (n: number) => THREE.TypedArray; normalized: boolean }

function attributesOf(g: THREE.BufferGeometry): Attr[] {
  const out: Attr[] = [];
  for (const name of Object.keys(g.attributes)) {
    if (name === 'skinIndex' || name === 'skinWeight') continue;
    const a = g.getAttribute(name) as THREE.BufferAttribute;
    out.push({
      name, size: a.itemSize, array: a.array as ArrayLike<number>,
      ctor: (a.array as THREE.TypedArray).constructor as new (n: number) => THREE.TypedArray, normalized: a.normalized,
    });
  }
  return out;
}

/**
 * The part of `tris` (vertex indices into `g`, already in the head's frame) on the `sign` side of x = 0, and not under
 * `floor`: clipped triangle by triangle, every attribute carried across the cut. Where the cut ran across the surface is
 * added to `section` as (z, y) pairs, two points a segment.
 */
export function clipSide(g: THREE.BufferGeometry, tris: ArrayLike<number>, sign: 1 | -1, floor: number, section: number[] | null): THREE.BufferGeometry | null {
  const attrs = attributesOf(g);
  // One vertex as every attribute's components in a row; position first, so x, y, z are at 0, 1, 2.
  attrs.sort((a, b) => Number(b.name === 'position') - Number(a.name === 'position'));
  const out: number[] = [];
  const vertex = (i: number): number[] => {
    const v: number[] = [];
    for (const a of attrs) for (let c = 0; c < a.size; c++) v.push(a.array[i * a.size + c]!);
    return v;
  };
  const clip = (poly: number[][], d: (p: number[]) => number, edge: number[][] | null): number[][] => {
    const res: number[][] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const da = d(a);
      const db = d(b);
      if (da >= 0) res.push(a);
      if ((da >= 0) !== (db >= 0)) {
        const t = da / (da - db);
        const p = a.map((x, k) => x + (b[k]! - x) * t);
        res.push(p);
        edge?.push(p);
      }
    }
    return res;
  };
  for (let i = 0; i < tris.length; i += 3) {
    let poly = [vertex(tris[i]!), vertex(tris[i + 1]!), vertex(tris[i + 2]!)];
    poly = clip(poly, p => p[1]! - floor, null);
    if (poly.length < 3) continue;
    const edge: number[][] = [];
    poly = clip(poly, p => sign * p[0]!, edge);
    if (section && edge.length === 2) section.push(edge[0]![2]!, edge[0]![1]!, edge[1]![2]!, edge[1]![1]!);
    for (let k = 1; k + 1 < poly.length; k++) out.push(...poly[0]!, ...poly[k]!, ...poly[k + 1]!);
  }
  if (out.length === 0) return null;
  const stride = attrs.reduce((n, a) => n + a.size, 0);
  const count = out.length / stride;
  const res = new THREE.BufferGeometry();
  let at = 0;
  for (const a of attrs) {
    const arr = new a.ctor(count * a.size);
    for (let i = 0; i < count; i++) for (let c = 0; c < a.size; c++) arr[i * a.size + c] = out[i * stride + at + c]!;
    res.setAttribute(a.name, new THREE.BufferAttribute(arr, a.size, a.normalized));
    at += a.size;
  }
  res.computeBoundingSphere();
  return res;
}

// ---------------------------------------------------------------------------------------------------------------------
// The cut face
// ---------------------------------------------------------------------------------------------------------------------

/** The outline of the head where it was cut, round `centre` (z, y): a radius for each of `around` directions. */
export function sectionOutline(section: readonly number[], centre: readonly [number, number], around: number): Float64Array {
  const r = new Float64Array(around);
  const note = (z: number, y: number): void => {
    const dz = z - centre[0];
    const dy = y - centre[1];
    const a = Math.atan2(dy, dz);
    const bin = ((Math.round((a / (2 * Math.PI)) * around) % around) + around) % around;
    r[bin] = Math.max(r[bin]!, Math.hypot(dz, dy));
  };
  for (let i = 0; i + 3 < section.length; i += 4) {
    for (let k = 0; k <= 10; k++) {
      const t = k / 10;
      note(section[i]! + (section[i + 2]! - section[i]!) * t, section[i + 1]! + (section[i + 3]! - section[i + 1]!) * t);
    }
  }
  // Directions the surface did not reach (the open neck): carried round from the neighbours that were.
  const have = [...r].map(v => v > 0);
  if (!have.some(Boolean)) return r.fill(0.1);
  for (let i = 0; i < around; i++) {
    if (have[i]) continue;
    let lo = 1;
    while (!have[(i - lo + around) % around]) lo++;
    let hi = 1;
    while (!have[(i + hi) % around]) hi++;
    const a = r[(i - lo + around) % around]!;
    const b = r[(i + hi) % around]!;
    r[i] = a + (b - a) * (lo / (lo + hi));
  }
  // A hair of smoothing: the head is round, the binned points are not.
  for (let pass = 0; pass < 2; pass++) {
    const src = r.slice();
    for (let i = 0; i < around; i++) r[i] = src[i]! * 0.5 + (src[(i + 1) % around]! + src[(i - 1 + around) % around]!) * 0.25;
  }
  return r;
}

const hash = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
const noise = (x: number, y: number): number => {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  return (hash(ix, iy) * (1 - u) + hash(ix + 1, iy) * u) * (1 - v) + (hash(ix, iy + 1) * (1 - u) + hash(ix + 1, iy + 1) * u) * v;
};

/** What the cut face is made of at one place, and how far it stands proud of the cut (metres, negative: sunk). */
export interface Tissue { name: 'skin' | 'fat' | 'bone' | 'dura' | 'brain' | 'fold' | 'cavity' | 'mouth' | 'tongue' | 'tooth' | 'cord' | 'meat'; proud: number }

const COLOR: Record<Tissue['name'], readonly [number, number, number]> = {
  skin: [0.26, 0.07, 0.07], fat: [0.66, 0.40, 0.16], bone: [0.76, 0.66, 0.47], dura: [0.24, 0.0, 0.01],
  brain: [0.70, 0.40, 0.40], fold: [0.34, 0.045, 0.06], cavity: [0.08, 0.0, 0.01], mouth: [0.17, 0.0, 0.01],
  tongue: [0.60, 0.15, 0.17], tooth: [0.86, 0.82, 0.70], cord: [0.80, 0.58, 0.34], meat: [0.48, 0.022, 0.026],
};
/** Blood run over a cut face: what it is mixed toward, and how much of the face it takes. */
const BLOOD: readonly [number, number, number] = [0.42, 0.0, 0.01];

/**
 * A head cut front to back, down its middle: `z` forward and `y` up from the head joint on a 1.85 m man, `s` the way from
 * the middle of the face of the cut (0) to its outline (1).
 */
export function tissueAt(z: number, y: number, s: number, seed = 0): Tissue {
  // The rim: skin, a line of fat, then (over the skull) bone.
  if (s > 0.965) return { name: 'skin', proud: 0.002 };
  if (s > 0.93) return { name: 'fat', proud: 0.001 };
  // The skull holds the brain: over the brow in front, over the neck's root behind.
  const brainFloor = z > 0.0 ? 0.085 : 0.045 + Math.max(0, z + 0.03) * 0.5;
  if (y > brainFloor) {
    if (s > 0.83) return { name: 'bone', proud: 0 };
    if (s > 0.79 || y < brainFloor + 0.008) return { name: 'dura', proud: -0.002 };
    // The folds: the dark winding lines of the cortex, deeper toward the rim; the white matter paler inside.
    const w = noise(z * 38 + seed + noise(y * 55, z * 55) * 2.2, y * 38 + noise(z * 47 + seed, y * 47) * 2.2);
    const line = Math.abs(w - 0.5);
    if (line < (s > 0.5 ? 0.075 : 0.035)) return { name: 'fold', proud: 0.002 };
    return { name: 'brain', proud: 0.006 + (1 - s) * 0.006 };
  }
  // The base of the skull, a bar of bone under the brain.
  if (y > brainFloor - 0.016 && z < 0.07) return { name: 'bone', proud: 0 };
  // The face: the sinuses, the nose, the palate, the teeth, the tongue, the jaw.
  if (z > 0.005) {
    if (y > 0.025 && y < 0.07 && z < 0.085) return { name: noise(z * 120, y * 120) > 0.62 ? 'meat' : 'cavity', proud: -0.006 };
    if (y > 0.012 && y <= 0.025) return { name: 'bone', proud: 0 };
    if (z > 0.062 && y > -0.004 && y <= 0.012) return { name: 'tooth', proud: 0.004 };
    if (y > -0.018 && y <= 0.012 && z < 0.07) return { name: y > 0.002 ? 'mouth' : 'tongue', proud: y > 0.002 ? -0.006 : 0.003 };
    if (z > 0.062 && y > -0.016 && y <= -0.004) return { name: 'tooth', proud: 0.004 };
    if (y > -0.044 && y <= -0.022 && z > 0.045) return { name: 'bone', proud: 0 };
    if (y <= -0.044 && z > 0.012 && z < 0.034) return { name: 'cavity', proud: -0.005 };
  }
  // The neck's bones, and the cord down them.
  if (z <= -0.012 && z > -0.052 && y <= brainFloor - 0.016) {
    if (z <= -0.036 && z > -0.044) return { name: 'cord', proud: 0.002 };
    const seg = ((y * 52) % 1 + 1) % 1;
    return { name: seg < 0.22 ? 'dura' : 'bone', proud: seg < 0.22 ? -0.002 : 0.001 };
  }
  return { name: 'meat', proud: -0.001 + noise(z * 80, y * 80) * 0.004 };
}

/**
 * The face of a cut as a mesh in the head's frame on x = 0, looking toward -`sign` (into the gap), painted by `tissueAt`.
 * `scale`: the head's size against a 1.85 m man's. `seared`: the energy blade's, burnt dark.
 */
export function sectionFace(
  outline: Float64Array, centre: readonly [number, number], sign: 1 | -1, scale: number, seared: boolean,
): THREE.BufferGeometry {
  const around = outline.length;
  const rings = YSplitTuning.rings;
  const n = 1 + around * rings;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  // The two faces are the two sides of one cut, but not the same picture twice.
  const seed = sign > 0 ? 0 : 7.31;
  const write = (i: number, z: number, y: number, s: number): void => {
    // The layers wander a few millimetres, as a blade through bone leaves them.
    const wz = z + (noise(z * 60 + seed, y * 60) - 0.5) * 0.008;
    const wy = y + (noise(z * 60, y * 60 + seed) - 0.5) * 0.008;
    const t = tissueAt(wz / scale, wy / scale, s, seed);
    const c = COLOR[t.name];
    const grain = 0.82 + 0.34 * noise(z * 210 + 3 + seed, y * 210 + 7);
    // Blood run down over it: streaks that fall from top to bottom, and pooled in what is sunk.
    const run = noise(z * 74 + seed * 3, y * 11 + noise(z * 30, y * 30) * 1.5);
    const soak = seared ? 0 : Math.min(0.85, Math.max(0, (run - 0.52) * 2.4) + (t.proud < -0.003 ? 0.25 : 0) + (y < centre[1] - 0.06 ? 0.2 : 0));
    const dark = seared ? (t.name === 'bone' || t.name === 'tooth' ? 0.28 : 0.11) : 1;
    pos[i * 3] = -sign * t.proud * scale;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    for (let k = 0; k < 3; k++) col[i * 3 + k] = (Math.min(1, c[k]! * grain) * (1 - soak) + BLOOD[k]! * soak) * dark;
    uv[i * 2] = z * 4;
    uv[i * 2 + 1] = y * 4;
  };
  write(0, centre[0], centre[1], 0);
  for (let r = 1; r <= rings; r++) {
    // Closer rings toward the edge, where the layers are thin.
    const s = Math.sin(((r / rings) * Math.PI) / 2);
    for (let a = 0; a < around; a++) {
      const th = (a / around) * 2 * Math.PI;
      const z = centre[0] + Math.cos(th) * outline[a]! * s;
      const y = centre[1] + Math.sin(th) * outline[a]! * s;
      write(1 + (r - 1) * around + a, z, y, s);
    }
  }
  const idx: number[] = [];
  // Wound so it faces -sign along x. Round the face in (z, y), counter-clockwise seen from -x is z toward y.
  const tri = (a: number, b: number, c: number): void => {
    if (sign > 0) idx.push(a, b, c);
    else idx.push(a, c, b);
  };
  for (let a = 0; a < around; a++) tri(0, 1 + a, 1 + ((a + 1) % around));
  for (let r = 1; r < rings; r++) {
    const inner = 1 + (r - 1) * around;
    const outer = 1 + r * around;
    for (let a = 0; a < around; a++) {
      const b = (a + 1) % around;
      tri(inner + a, outer + a, outer + b);
      tri(inner + a, outer + b, inner + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/** The neck's cut top, facing up under the halves: meat, the windpipe in front, the bone and cord behind. */
function stumpTop(scale: number, seared: boolean): THREE.BufferGeometry {
  const around = 40;
  const rings = 9;
  const T = YSplitTuning.stump;
  const n = 1 + around * rings;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const write = (i: number, x: number, z: number, s: number): void => {
    const back = Math.hypot(x / 0.019, (z + 0.026) / 0.019);
    const pipe = Math.hypot(x / 0.013, (z - 0.025) / 0.012);
    let name: Tissue['name'] = 'meat';
    let up = noise(x * 90 + 1, z * 90 + 5) * 0.008 - s * s * 0.012;
    if (s > 0.9) name = s > 0.95 ? 'skin' : 'fat';
    else if (back < 1) {
      name = back < 0.36 ? 'cord' : 'bone';
      up += 0.006;
    } else if (pipe < 1) {
      name = pipe < 0.62 ? 'cavity' : 'fat';
      up += pipe < 0.62 ? -0.012 : 0.004;
    } else if (noise(x * 55, z * 55) > 0.66) name = 'dura';
    const c = COLOR[name];
    const dark = seared ? (name === 'bone' ? 0.28 : 0.11) : 1;
    pos[i * 3] = x * scale;
    pos[i * 3 + 1] = (T.up + up) * scale;
    pos[i * 3 + 2] = (T.forward + z) * scale;
    col[i * 3] = c[0] * dark;
    col[i * 3 + 1] = c[1] * dark;
    col[i * 3 + 2] = c[2] * dark;
    uv[i * 2] = x * 4;
    uv[i * 2 + 1] = z * 4;
  };
  write(0, 0, 0, 0);
  for (let r = 1; r <= rings; r++) {
    const s = r / rings;
    for (let a = 0; a < around; a++) {
      const th = (a / around) * 2 * Math.PI;
      write(1 + (r - 1) * around + a, Math.cos(th) * T.x * s, Math.sin(th) * T.z * s, s);
    }
  }
  const idx: number[] = [];
  for (let a = 0; a < around; a++) idx.push(0, 1 + ((a + 1) % around), 1 + a);
  for (let r = 1; r < rings; r++) {
    const inner = 1 + (r - 1) * around;
    const outer = 1 + r * around;
    for (let a = 0; a < around; a++) {
      const b = (a + 1) % around;
      idx.push(inner + a, outer + b, outer + a, inner + a, inner + b, outer + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

/**
 * The open throat: an almond-shaped gape in the front of the neck, deep and dark in the middle, its lips turned out wet
 * and red, bent round the neck. Drawn about the origin facing +Z. `seared`: black, its lips still glowing.
 */
function gashShape(scale: number, seared: boolean): THREE.BufferGeometry {
  const around = 36;
  const rings = 6;
  const T = YSplitTuning.gash;
  const n = 1 + around * rings;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const write = (i: number, a: number, r: number): void => {
    const c = Math.cos(a);
    const x = c * T.x * r;
    // Pointed at the ends, ragged along the lips.
    const y = Math.sin(a) * T.y * Math.pow(Math.max(0, 1 - Math.abs(c) ** 2.2), 0.25) * r * (1 + (noise(c * 7 + 3, a * 2) - 0.5) * 0.45 * r);
    const lip = Math.max(0, 1 - Math.abs(r - 0.82) / 0.2);
    pos[i * 3] = x * scale;
    pos[i * 3 + 1] = y * scale;
    // Round the neck, sunk in the middle, proud at the lips.
    pos[i * 3 + 2] = (-(x * x) / 0.12 + lip * 0.007 - (1 - r) * 0.004) * scale;
    const wet = r > 0.66;
    const color: readonly [number, number, number] = seared
      ? (wet && r < 0.98 ? [1.0, 0.4, 0.08] : [0.03, 0.015, 0.01])
      : r > 0.94 ? [0.3, 0.02, 0.03] : wet ? [0.78, 0.05, 0.06] : r > 0.35 ? [0.28, 0.0, 0.01] : [0.07, 0.0, 0.005];
    col.set(color, i * 3);
  };
  write(0, 0, 0);
  for (let r = 1; r <= rings; r++) for (let a = 0; a < around; a++) write(1 + (r - 1) * around + a, (a / around) * 2 * Math.PI, r / rings);
  const idx: number[] = [];
  for (let a = 0; a < around; a++) idx.push(0, 1 + a, 1 + ((a + 1) % around));
  for (let r = 1; r < rings; r++) {
    const inner = 1 + (r - 1) * around;
    const outer = 1 + r * around;
    for (let a = 0; a < around; a++) {
      const b = (a + 1) % around;
      idx.push(inner + a, outer + a, outer + b, inner + a, outer + b, inner + b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

let gashMaterial: THREE.MeshPhysicalMaterial | null = null;
const gashLook = (): THREE.Material =>
  (gashMaterial ??= new THREE.MeshPhysicalMaterial({
    vertexColors: true, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.12, emissive: new THREE.Color(0x1a0102),
    side: THREE.DoubleSide,
  }));

// ---------------------------------------------------------------------------------------------------------------------
// The split
// ---------------------------------------------------------------------------------------------------------------------

let insideMaterial: THREE.MeshStandardMaterial | null = null;
/** The inside of a cut helmet, seen past its edge: dark, wet. */
const inside = (): THREE.Material =>
  (insideMaterial ??= new THREE.MeshStandardMaterial({ color: 0x1c0406, roughness: 0.4, metalness: 0.1, side: THREE.BackSide }));
let searMaterial: THREE.MeshStandardMaterial | null = null;
const seared = (): THREE.Material =>
  (searMaterial ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }));

let strandMaterial: THREE.MeshPhysicalMaterial | null = null;
const sinew = (): THREE.Material =>
  (strandMaterial ??= new THREE.MeshPhysicalMaterial({
    color: 0x5a0508, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.15, emissive: new THREE.Color(0x1c0103),
  }));
/** A sinew drawn unit long along +y, thin in the middle. */
let strandGeometry: THREE.BufferGeometry | null = null;
const strandShape = (): THREE.BufferGeometry => {
  if (strandGeometry) return strandGeometry;
  const g = new THREE.CylinderGeometry(1, 1, 1, 6, 8, true);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getY(i) + 0.5;
    const waist = 0.42 + 0.58 * Math.pow(Math.abs(t - 0.5) * 2, 2);
    p.setXYZ(i, p.getX(i) * waist, p.getY(i) + 0.5, p.getZ(i) * waist);
  }
  g.computeVertexNormals();
  return (strandGeometry = g);
};

/** A split built and not yet shown: `mount` puts it on him. */
export class YSplit implements HeadSplit {
  readonly group = new THREE.Group();
  /** His left half (+x) and his right. */
  private readonly halves: { sign: 1 | -1; pivot: THREE.Group; tip: THREE.Vector3 }[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private glowMaterial: THREE.MeshBasicMaterial | null = null;
  private readonly glows: THREE.Mesh[] = [];
  private readonly strands: { mesh: THREE.Mesh; at: THREE.Vector3; r: number; parts: number; gone: boolean }[] = [];
  mounted = false;
  /**
   * What hung on his head bone and was cut into the halves: hidden as they go on, shown again when they are freed. His
   * armour plates are meshes put straight on the bone, which a stand-in does not hide by itself.
   */
  private readonly originals: THREE.Object3D[] = [];
  /** The throat's gape, on the neck bone from the first `throat` until the halves go on. */
  private gash: THREE.Mesh | null = null;
  /** What gore does as the halves go on him (the blood, the throat's pump stopped). */
  onMount: (() => void) | null = null;
  /** The hinge's height over the head joint (and how far out each half's pivot sits at closed). */
  private readonly hingeAt = new THREE.Vector3();
  private hingeOut = 0;
  private readonly scale: number;

  private constructor(private readonly char: CharacterInstance) {
    this.scale = char.rig.height / 1.85;
    this.group.name = 'ysplit';
  }

  /**
   * His head, baked as it is now, cut down his middle. Null for a rig with no head to cut (a machine's, a test body).
   */
  static build(char: CharacterInstance, deps: YSplitDeps, opts: HeadSplitOptions = {}): YSplit | null {
    const head = char.bones[HB.head];
    if (!head || char.rig.bones[HB.head]?.name !== 'head' || char.severed.has('head') || !char.bakePose) return null;
    const scale = char.rig.height / 1.85;
    head.updateWorldMatrix(true, false);
    _inv.copy(head.matrixWorld).invert();
    const split = new YSplit(char);

    // His own head's skin, in the head's frame.
    const body = char.bakePose(false, true);
    const si = body.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
    const sw = body.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
    const idx = body.getIndex();
    if (!si || !sw || !idx) {
      body.dispose();
      return null;
    }
    const weight = (i: number): number => {
      let w = 0;
      for (let k = 0; k < 4; k++) {
        const b = si.getComponent(i, k);
        if (b === HB.head || b === HB.neck) w += sw.getComponent(i, k);
      }
      return w;
    };
    const tris: number[] = [];
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      if (weight(a) >= 0.5 && weight(b) >= 0.5 && weight(c) >= 0.5) tris.push(a, b, c);
    }
    body.applyMatrix4(_inv);
    // The skin's own turn from bind (its detail and normal map ride on it) goes into the head's frame with it.
    const turns = body.getAttribute('aSkinQuat') as THREE.BufferAttribute | undefined;
    if (turns) {
      head.getWorldQuaternion(_qb).invert();
      for (let i = 0; i < turns.count; i++) {
        _q.fromBufferAttribute(turns, i).premultiply(_qb);
        turns.setXYZW(i, _q.x, _q.y, _q.z, _q.w);
      }
    }
    const floor = YSplitTuning.floor * scale;
    const T = YSplitTuning.hinge;
    split.hingeAt.set(0, T.up * scale, 0);
    split.hingeOut = T.out * scale;
    const sections: [number[], number[]] = [[], []];
    const skins: (THREE.BufferGeometry | null)[] = [
      clipSide(body, tris, 1, floor, sections[0]),
      clipSide(body, tris, -1, floor, sections[1]),
    ];
    body.dispose();
    if (!skins[0] || !skins[1]) {
      for (const g of skins) g?.dispose();
      return null;
    }

    // Everything worn on the head, cut with it.
    const worn: { mesh: THREE.Mesh; geometry: THREE.BufferGeometry }[] = [];
    head.updateWorldMatrix(false, true);
    for (const child of head.children) {
      if (!child.visible || (child as THREE.Bone).isBone) continue;
      split.originals.push(child);
      child.traverse(o => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.visible || !mesh.geometry.getAttribute('position')) return;
        const g = mesh.geometry.clone();
        _m.multiplyMatrices(_inv, mesh.matrixWorld);
        g.applyMatrix4(_m);
        worn.push({ mesh, geometry: g });
      });
    }

    // The faces of the cut, from where both sides' skin and gear ran across the middle.
    const section = sections[0].concat(sections[1]);
    let loZ = Infinity, hiZ = -Infinity, loY = Infinity, hiY = -Infinity;
    const top = YSplitTuning.crown * scale;
    for (let i = 0; i < section.length; i += 2) {
      if (section[i + 1]! > top) continue;
      loZ = Math.min(loZ, section[i]!);
      hiZ = Math.max(hiZ, section[i]!);
      loY = Math.min(loY, section[i + 1]!);
      hiY = Math.max(hiY, section[i + 1]!);
    }
    const centre: [number, number] = Number.isFinite(loZ) ? [(loZ + hiZ) / 2, Math.max(floor + 0.1 * scale, (loY + hiY) / 2)] : [0, 0.07 * scale];
    const outline = sectionOutline(section, centre, YSplitTuning.around);
    // Nothing of the face of the cut hangs under the neck's floor, or stands over the top of the skull.
    for (let a = 0; a < outline.length; a++) {
      const s = Math.sin((a / outline.length) * 2 * Math.PI);
      if (s < -1e-3) outline[a] = Math.min(outline[a]!, (floor - centre[1]) / s);
      else if (s > 1e-3) outline[a] = Math.min(outline[a]!, (top - centre[1]) / s);
    }

    const dry = opts.seared === true;
    const keep = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
      split.geometries.push(g);
      return g;
    };
    const cutMesh = (g: THREE.BufferGeometry): THREE.Mesh => {
      if (dry) return new THREE.Mesh(g, seared());
      const m = new THREE.InstancedMesh(g, deps.flesh, 1);
      m.setMatrixAt(0, IDENTITY);
      m.setColorAt(0, burnTint(_tint, 0, 0, deps.time, 0));
      return m;
    };
    const skin = char.skinMaterial;
    if (dry) split.glowMaterial = new THREE.MeshBasicMaterial({ color: 0xff9a3c, transparent: true, opacity: 1, toneMapped: false });

    for (let k = 0; k < 2; k++) {
      const sign: 1 | -1 = k === 0 ? 1 : -1;
      const pivot = new THREE.Group();
      pivot.name = sign > 0 ? 'ysplit:left' : 'ysplit:right';
      const hinge = _v.set(sign * T.out * scale, T.up * scale, 0);
      pivot.position.copy(hinge);
      const part = new THREE.Group();
      part.position.copy(hinge).negate();
      pivot.add(part);

      const add = (mesh: THREE.Object3D): void => {
        mesh.traverse(o => {
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
        });
        part.add(mesh);
      };
      const skinMesh = new THREE.InstancedMesh(keep(skins[k]!), skin, 1);
      skinMesh.setMatrixAt(0, IDENTITY);
      skinMesh.setColorAt(0, burnTint(_tint, 0, 0, deps.time, 0));
      add(skinMesh);
      // Whatever of the shell stands past the face of the cut is dark inside, not a hole.
      add(new THREE.Mesh(skins[k]!, inside()));
      add(cutMesh(keep(sectionFace(outline, centre, sign, scale, dry))));
      for (const w of worn) {
        const wornIndex = w.geometry.index ? (w.geometry.index.array as ArrayLike<number>) : [...Array(w.geometry.getAttribute('position').count).keys()];
        const cut = clipSide(w.geometry, wornIndex, sign, floor, null);
        if (!cut) continue;
        const material = Array.isArray(w.mesh.material) ? w.mesh.material[0]! : w.mesh.material;
        add(new THREE.Mesh(keep(cut), material));
        add(new THREE.Mesh(cut, inside()));
      }
      if (split.glowMaterial) {
        // The seared edge: a thin line round the cut face, still hot.
        const pts: THREE.Vector3[] = [];
        for (let a = 0; a < outline.length; a++) {
          const th = (a / outline.length) * 2 * Math.PI;
          pts.push(new THREE.Vector3(-sign * 0.004 * scale, centre[1] + Math.sin(th) * outline[a]! * 0.95, centre[0] + Math.cos(th) * outline[a]! * 0.95));
        }
        const line = new THREE.Mesh(keep(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 96, 0.0028 * scale, 5, true)), split.glowMaterial);
        split.glows.push(line);
        part.add(line);
      }
      split.group.add(pivot);
      split.halves.push({ sign, pivot, tip: new THREE.Vector3(sign * 0.02 * scale, centre[1] + outline[Math.round(outline.length / 4)]!, centre[0]) });
    }
    for (const w of worn) w.geometry.dispose();
    split.group.add(cutMesh(keep(stumpTop(scale, dry))));
    if (!dry) {
      for (const st of YSplitTuning.strands) {
        const mesh = new THREE.Mesh(strandShape(), sinew());
        mesh.visible = false;
        mesh.frustumCulled = false;
        split.group.add(mesh);
        split.strands.push({ mesh, at: new THREE.Vector3(0, st.y * scale, st.z * scale), r: st.r * scale, parts: st.parts * scale, gone: false });
      }
    }
    return split;
  }

  /** Opens the throat round the blade, 0 a slit to 1 gaping. */
  throat(k: number): void {
    const u = Math.min(1, Math.max(0, k));
    const neck = this.char.bones[HB.neck];
    if (!neck || this.mounted) return;
    if (!this.gash) {
      if (u <= 0) return;
      const T = YSplitTuning.gash;
      const dry = this.glowMaterial !== null;
      const geometry = gashShape(this.scale, dry);
      this.geometries.push(geometry);
      this.gash = new THREE.Mesh(geometry, dry ? seared() : gashLook());
      this.gash.name = 'ysplit:throat';
      this.gash.position.set(0, T.up * this.scale, T.forward * this.scale);
      this.char.attachProp(HB.neck, this.gash, true);
    }
    this.gash.visible = u > 0;
    this.gash.scale.set(0.55 + 0.45 * u, 0.12 + 0.88 * u, 1);
  }

  /** On his head bone, where his head was (the skin and gear folded away). False if the head is gone or stood in for. */
  mount(): boolean {
    if (this.mounted) return true;
    if (this.char.severed.has('head') || !this.char.standIn) return false;
    this.mounted = this.char.standIn(HB.head, this.group, true);
    if (!this.mounted) return false;
    for (const o of this.originals) o.visible = false;
    // The cut runs up through where the gape was.
    if (this.gash) this.gash.visible = false;
    this.onMount?.();
    return true;
  }

  open(left: number, right: number = left): void {
    for (const h of this.halves) {
      const k = h.sign > 0 ? left : right;
      // Turned so the cut face looks to his front, then leaned out to its side (the crown away from the middle).
      _q.setFromAxisAngle(UP, h.sign * YSplitTuning.turn * Math.min(1, k * 1.2));
      _qb.setFromAxisAngle(FRONT, -h.sign * YSplitTuning.lean * k);
      h.pivot.quaternion.multiplyQuaternions(_qb, _q);
      h.pivot.position.set(h.sign * (this.hingeOut + YSplitTuning.spread * this.scale * Math.min(1.1, k)), this.hingeAt.y, 0);
      h.pivot.updateMatrix();
    }
    this.stretch();
  }

  /** Where `at` (a point of the closed head) is now that its half has moved, in the group's frame. */
  private onHalf(side: 0 | 1, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const h = this.halves[side]!;
    return out.copy(at).sub(_v.set(h.sign * this.hingeOut, this.hingeAt.y, 0)).applyQuaternion(h.pivot.quaternion).add(h.pivot.position);
  }

  /** The sinews between the two faces: each thins as the gap opens, and parts for good past its length. */
  private stretch(): void {
    for (const st of this.strands) {
      const a = this.onHalf(0, st.at, _a);
      const b = this.onHalf(1, st.at, _b);
      const gap = _d.subVectors(b, a).length();
      st.gone ||= gap > st.parts;
      st.mesh.visible = !st.gone && gap > 0.012 * this.scale;
      if (!st.mesh.visible) continue;
      st.mesh.position.copy(a);
      st.mesh.quaternion.setFromUnitVectors(UP, _d.divideScalar(gap));
      const thin = st.r * Math.max(0.3, 1 - (gap / st.parts) * 0.75);
      st.mesh.scale.set(thin, gap, thin);
    }
  }

  tip(side: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
    const h = this.halves[side > 0 ? 0 : 1]!;
    this.group.updateWorldMatrix(true, false);
    h.pivot.updateMatrix();
    return out.copy(h.tip).sub(h.pivot.position).applyQuaternion(h.pivot.quaternion).add(h.pivot.position).applyMatrix4(this.group.matrixWorld);
  }

  base(out: THREE.Vector3): THREE.Vector3 {
    this.group.updateWorldMatrix(true, false);
    return out.copy(this.hingeAt).applyMatrix4(this.group.matrixWorld);
  }

  /** The way a half's cut face looks, world. */
  faceNormal(side: 1 | -1, out: THREE.Vector3): THREE.Vector3 {
    const h = this.halves[side > 0 ? 0 : 1]!;
    this.group.updateWorldMatrix(true, false);
    return out.set(-side, 0, 0).applyQuaternion(h.pivot.quaternion).applyNormalMatrix(_n.getNormalMatrix(this.group.matrixWorld)).normalize();
  }

  glow(k: number): void {
    if (!this.glowMaterial) return;
    this.glowMaterial.opacity = Math.min(1, Math.max(0, k));
    for (const g of this.glows) g.visible = k > 0.01;
  }

  /** On the body still: false once the pool has taken it back (`CharacterInstance` reset removes what it was given). */
  get worn(): boolean {
    return this.group.parent !== null;
  }

  /** The body has let go of what it was given: the halves, or, never cut, the gape. */
  get dropped(): boolean {
    return this.mounted ? !this.worn : this.gash !== null && this.gash.parent === null;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.gash?.removeFromParent();
    // Back as they were for the next man in this body (one that has since left the bone is somebody else's now).
    if (this.mounted) for (const o of this.originals) if (o.parent === this.char.bones[HB.head]) o.visible = true;
    this.originals.length = 0;
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.glowMaterial?.dispose();
  }
}

/** The splits made, kept so their geometry is freed when their bodies go back to the pool. */
export class YSplits {
  private readonly list: YSplit[] = [];

  get count(): number {
    return this.list.length;
  }

  add(split: YSplit): void {
    this.list.push(split);
    while (this.list.length > YSplitTuning.max) {
      const free = this.list.findIndex(s => !s.worn);
      this.list.splice(free >= 0 && free < this.list.length - 1 ? free : 0, 1)[0]!.dispose();
    }
  }

  /** The one on or waiting for `char`. */
  of(group: THREE.Object3D): YSplit | undefined {
    return this.list.find(s => s.group === group);
  }

  /** Every frame: a split whose body has dropped it is freed. */
  update(): void {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const s = this.list[i]!;
      if (s.dropped) {
        s.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  clear(): void {
    for (const s of this.list) s.dispose();
    this.list.length = 0;
  }
}
