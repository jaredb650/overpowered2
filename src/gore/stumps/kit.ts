/**
 * The modelling kit for the generic stumps (docs/notes/stumps.md): a triangle soup that carries what each vertex is made
 * of, and the handful of forms every stump is built from. Skin and bone are thin shells cut along a ragged surface with a
 * real edge between their two faces (`thickShell`); soft tissue is a closed lump pressed flat where it was cut (`blob` with
 * a `press`); vessels, cords and strands are `tube`s; anything else is rings joined up (`loft`) and closed (`fan`).
 *
 * Nothing here knows about the game: it runs in Node for the tests, once per kind at load in the browser.
 */
import * as THREE from 'three';

// ---------------------------------------------------------------------------------------------------------------------
// Noise
// ---------------------------------------------------------------------------------------------------------------------

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}

/** Value noise, -1..1, one feature per unit. */
export function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = hash3(ix, iy, iz), b = hash3(ix + 1, iy, iz), c = hash3(ix, iy + 1, iz), d = hash3(ix + 1, iy + 1, iz);
  const e = hash3(ix, iy, iz + 1), f = hash3(ix + 1, iy, iz + 1), g = hash3(ix, iy + 1, iz + 1), h = hash3(ix + 1, iy + 1, iz + 1);
  const x0 = a + (b - a) * fx, x1 = c + (d - c) * fx, x2 = e + (f - e) * fx, x3 = g + (h - g) * fx;
  const y0 = x0 + (x1 - x0) * fy, y1 = x2 + (x3 - x2) * fy;
  return (y0 + (y1 - y0) * fz) * 2 - 1;
}

/** Fractal noise, about -1..1. */
export function fbm(x: number, y: number, z: number, octaves = 3): number {
  let sum = 0, amp = 0.5, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += noise(x, y, z) * amp;
    norm += amp;
    amp *= 0.5;
    x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; z = z * 2.03 + 3.1;
  }
  return sum / norm;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const sstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const mix = (a: number, b: number, t: number) => a + (b - a) * t;

// ---------------------------------------------------------------------------------------------------------------------
// What a vertex is made of
// ---------------------------------------------------------------------------------------------------------------------

/**
 * One vertex's surface. `r g b` is its colour (linear). `fibre`, `sulci` and `bone` say how much of the shader's muscle
 * grain, brain folds and bone pitting it takes; `wet` how wet it is (shine and clearcoat); `neck` and `head` how much of
 * the body's own two colours it is multiplied by (the skin or hood on the neck, and on the head); `soak` how much blood
 * lies over it.
 */
export class Paint {
  r = 0; g = 0; b = 0;
  fibre = 0; sulci = 0; bone = 0;
  /** A brain cut across: grey ribbons of cortex folding through white. */
  slice = 0;
  wet = 0; neck = 0; head = 0;
  /** Blood on it, drawn per pixel with a ragged edge: for what is dry underneath (skin, bone, teeth). */
  soak = 0;

  set(c: THREE.Color, wet = 0): this {
    this.r = c.r; this.g = c.g; this.b = c.b;
    this.fibre = this.sulci = this.bone = this.slice = this.neck = this.head = this.soak = 0;
    this.wet = wet;
    return this;
  }
  copy(o: Paint): this {
    this.r = o.r; this.g = o.g; this.b = o.b; this.fibre = o.fibre; this.sulci = o.sulci; this.bone = o.bone; this.slice = o.slice;
    this.wet = o.wet; this.neck = o.neck; this.head = o.head; this.soak = o.soak;
    return this;
  }
  /** Toward another colour, keeping what it is made of. */
  tint(c: THREE.Color, t: number): this {
    this.r += (c.r - this.r) * t; this.g += (c.g - this.g) * t; this.b += (c.b - this.b) * t;
    return this;
  }
  shade(f: number): this {
    this.r *= f; this.g *= f; this.b *= f;
    return this;
  }
  /** Blood over it by `t`, with a ragged edge the shader draws. */
  stain(t: number): this {
    this.soak = Math.max(this.soak, clamp01(t));
    return this;
  }
  /** Soaked in blood by `t`: its colour, its shine, and less of whatever it was underneath. */
  blood(t: number, dark = 0): this {
    t = clamp01(t);
    const c = dark > 0 ? _c.copy(BLOOD).lerp(CLOT, clamp01(dark)) : BLOOD;
    this.tint(c, t);
    const k = 1 - t;
    this.neck *= k; this.head *= k; this.sulci *= k; this.slice *= 1 - t * 0.6; this.bone *= 1 - t * 0.8; this.fibre *= 1 - t * 0.6;
    this.wet = Math.max(this.wet, mix(this.wet, 1, t));
    return this;
  }
}

const _c = new THREE.Color();
const hex = (h: number) => new THREE.Color(h);

/** Blood is saturated red (docs/DESIGN.md section 3): fresh on a surface, and where it lies thick. */
export const BLOOD = hex(0x860506);
export const CLOT = hex(0x3a0204);
export const MUSCLE = hex(0x8c1614);
export const MUSCLE_DEEP = hex(0x4e080a);
export const FAT = hex(0xd8b060);
export const BONE = hex(0xd9cbaa);
export const SPONGE = hex(0xb4553f);
export const MARROW = hex(0x7a1012);
export const BRAIN = hex(0xb9807c);
export const WHITE_MATTER = hex(0xecd9cc);
export const CARTILAGE = hex(0xd9d6c8);
export const TOOTH = hex(0xeee8d6);
export const GUM = hex(0xb23c48);
export const TONGUE = hex(0xae3a46);
export const ARTERY = hex(0xcf8f84);
export const VEIN = hex(0x4c2148);
export const CORD = hex(0xeadfc9);
export const LUMEN = hex(0x1c0204);
const WHITE = hex(0xffffff);

/** Presets. Each writes `out` and returns it; `k` is any 0..1 variation along the piece. */
export const tissue = {
  /** The body's own covering on the neck: white here, the fit's neck colour in the shader. */
  neck: (out: Paint, k = 1) => { out.set(WHITE, 0.05).shade(0.82 + 0.18 * k); out.neck = 1; return out; },
  /** The body's own covering on the head. */
  head: (out: Paint, k = 1) => { out.set(WHITE, 0.05).shade(0.82 + 0.18 * k); out.head = 1; return out; },
  muscle: (out: Paint, k = 0.5) => { out.set(_c.copy(MUSCLE_DEEP).lerp(MUSCLE, k), 0.7); out.fibre = 1; return out; },
  fat: (out: Paint, k = 0.5) => out.set(_c.copy(FAT).lerp(BLOOD, 0.15 + 0.3 * (1 - k)), 0.7),
  bone: (out: Paint, k = 1) => { out.set(_c.copy(BONE).multiplyScalar(0.86 + 0.14 * k), 0.3); out.bone = 0.6; return out; },
  /** The inside of a broken bone: red spongy bone between the hard outer layers. */
  sponge: (out: Paint, k = 0.5) => { out.set(_c.copy(MARROW).lerp(SPONGE, k), 0.55); out.bone = 1; return out; },
  brain: (out: Paint, k = 0.5) => { out.set(_c.copy(BRAIN).multiplyScalar(0.85 + 0.3 * k), 0.78); out.sulci = 1; return out; },
  whiteMatter: (out: Paint, k = 0.5) => out.set(_c.copy(WHITE_MATTER).lerp(BRAIN, 0.5 * (1 - k)), 0.9),
  blood: (out: Paint, k = 0) => out.set(_c.copy(BLOOD).lerp(CLOT, k), 1),
  /** Blood lying level: a pool is not a mirror, or under the game's light it turns into a pale sheet. */
  pool: (out: Paint, k = 0) => out.set(_c.copy(BLOOD).lerp(CLOT, k), 0.3),
  cartilage: (out: Paint, k = 1) => out.set(_c.copy(CARTILAGE).multiplyScalar(0.8 + 0.2 * k), 0.7),
  tooth: (out: Paint, k = 1) => out.set(_c.copy(TOOTH).multiplyScalar(0.84 + 0.16 * k), 0.75),
  gum: (out: Paint, k = 0.5) => out.set(_c.copy(GUM).multiplyScalar(0.8 + 0.4 * k), 0.95),
  tongue: (out: Paint, k = 0.5) => { out.set(_c.copy(TONGUE).multiplyScalar(0.8 + 0.4 * k), 0.9); out.fibre = 0.35; return out; },
  artery: (out: Paint, k = 1) => out.set(_c.copy(ARTERY).multiplyScalar(0.8 + 0.2 * k), 0.8),
  vein: (out: Paint, k = 1) => out.set(_c.copy(VEIN).multiplyScalar(0.8 + 0.2 * k), 0.85),
  cord: (out: Paint, k = 1) => out.set(_c.copy(CORD).multiplyScalar(0.85 + 0.15 * k), 0.85),
  lumen: (out: Paint) => out.set(LUMEN, 1),
};

export type Painter = (p: THREE.Vector3, out: Paint, i: number, j: number) => Paint;

// ---------------------------------------------------------------------------------------------------------------------
// The soup
// ---------------------------------------------------------------------------------------------------------------------

/** Vertices and triangles as they are collected. Shared vertices shade smooth; a crease is two vertices in one place. */
export class Soup {
  pos: number[] = [];
  readonly col: number[] = [];
  readonly tis: number[] = [];
  readonly coat: number[] = [];
  idx: number[] = [];

  get vertices(): number { return this.pos.length / 3; }
  get triangles(): number { return this.idx.length / 3; }

  add(p: THREE.Vector3, t: Paint): number {
    this.pos.push(p.x, p.y, p.z);
    // Noise in a painter may push a value past its ends: nothing leaves here outside 0..1.
    this.col.push(clamp01(t.r), clamp01(t.g), clamp01(t.b));
    this.tis.push(clamp01(t.fibre), clamp01(t.sulci), clamp01(t.bone), clamp01(t.slice));
    this.coat.push(clamp01(t.wet), clamp01(t.neck), clamp01(t.head), clamp01(t.soak));
    return this.pos.length / 3 - 1;
  }
  tri(a: number, b: number, c: number): void {
    if (a === b || b === c || a === c) return;
    this.idx.push(a, b, c);
  }
  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }
  point(i: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.pos[i * 3]!, this.pos[i * 3 + 1]!, this.pos[i * 3 + 2]!);
  }

  /** Smooth normals across shared vertices, weighted by each face's area. */
  normals(): Float32Array {
    const n = new Float32Array(this.pos.length);
    const p = this.pos;
    for (let i = 0; i < this.idx.length; i += 3) {
      const a = this.idx[i]! * 3, b = this.idx[i + 1]! * 3, c = this.idx[i + 2]! * 3;
      const ux = p[b]! - p[a]!, uy = p[b + 1]! - p[a + 1]!, uz = p[b + 2]! - p[a + 2]!;
      const vx = p[c]! - p[a]!, vy = p[c + 1]! - p[a + 1]!, vz = p[c + 2]! - p[a + 2]!;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      for (const k of [a, b, c]) { n[k] = n[k]! + nx; n[k + 1] = n[k + 1]! + ny; n[k + 2] = n[k + 2]! + nz; }
    }
    for (let i = 0; i < n.length; i += 3) {
      const l = Math.hypot(n[i]!, n[i + 1]!, n[i + 2]!) || 1;
      n[i] = n[i]! / l; n[i + 1] = n[i + 1]! / l; n[i + 2] = n[i + 2]! / l;
    }
    return n;
  }

  /** The finished geometry. `warp` may move every point first (a fit to one body): normals follow. */
  geometry(warp?: (p: THREE.Vector3) => void): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    if (warp) {
      const fitted = new Soup();
      fitted.pos = this.pos.slice();
      fitted.idx = this.idx;
      const p = new THREE.Vector3();
      for (let i = 0; i < fitted.pos.length; i += 3) {
        warp(p.set(fitted.pos[i]!, fitted.pos[i + 1]!, fitted.pos[i + 2]!));
        fitted.pos[i] = p.x; fitted.pos[i + 1] = p.y; fitted.pos[i + 2] = p.z;
      }
      g.setAttribute('position', new THREE.Float32BufferAttribute(fitted.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(fitted.normals(), 3));
    } else {
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(this.normals(), 3));
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aTis', new THREE.Float32BufferAttribute(this.tis, 4));
    g.setAttribute('aCoat', new THREE.Float32BufferAttribute(this.coat, 4));
    g.setIndex(this.pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const _pt = new Paint();
const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const _u = new THREE.Vector3();

// ---------------------------------------------------------------------------------------------------------------------
// Forms
// ---------------------------------------------------------------------------------------------------------------------

/**
 * Joins rings of equal length into a skin. Each ring is a closed loop unless `open`. Seen from outside, ring i+1 is
 * "above" ring i when the loops run anticlockwise looking down their own advance; `flip` turns the faces over.
 * Returns the vertex ids, ring by ring.
 */
export function loft(s: Soup, rings: readonly (readonly THREE.Vector3[])[], paint: Painter, o: { open?: boolean; flip?: boolean } = {}): number[][] {
  const ids = rings.map((ring, i) => ring.map((p, j) => s.add(p, paint(p, _pt, i, j))));
  join(s, ids, o);
  return ids;
}

/** Faces between rings of vertices that already exist. */
export function join(s: Soup, ids: readonly (readonly number[])[], o: { open?: boolean; flip?: boolean } = {}): void {
  for (let i = 0; i + 1 < ids.length; i++) {
    const a = ids[i]!, b = ids[i + 1]!;
    const n = a.length;
    for (let j = 0; j < (o.open ? n - 1 : n); j++) {
      const k = (j + 1) % n;
      if (o.flip) s.quad(a[j]!, b[j]!, b[k]!, a[k]!);
      else s.quad(a[j]!, a[k]!, b[k]!, b[j]!);
    }
  }
}

/** Closes a loop of existing vertices onto one new point: a dome that shades smooth into the loop. `up` faces that way. */
export function fan(s: Soup, loop: readonly number[], centre: THREE.Vector3, paint: Paint, flip = false): number {
  const c = s.add(centre, paint);
  for (let j = 0; j < loop.length; j++) {
    const k = (j + 1) % loop.length;
    if (flip) s.tri(c, loop[k]!, loop[j]!);
    else s.tri(c, loop[j]!, loop[k]!);
  }
  return c;
}

/** The same loop again as new vertices, so the surface creases there. */
export function crease(s: Soup, loop: readonly number[], paint: (p: THREE.Vector3, out: Paint, j: number) => Paint): number[] {
  return loop.map((id, j) => {
    s.point(id, _p);
    return s.add(_p, paint(_p, _pt, j));
  });
}

/** A loop of `n` points round `centre` in the plane square to `axis`: radius `r(angle, j)`, starting toward `side`. */
export function ring(centre: THREE.Vector3, axis: THREE.Vector3, side: THREE.Vector3, n: number, r: (a: number, j: number) => number, squash = 1): THREE.Vector3[] {
  const x = _t.copy(side).addScaledVector(axis, -side.dot(axis)).normalize().clone();
  const z = new THREE.Vector3().crossVectors(x, axis).normalize();
  const out: THREE.Vector3[] = [];
  for (let j = 0; j < n; j++) {
    const a = (j / n) * Math.PI * 2;
    const rr = r(a, j);
    out.push(new THREE.Vector3().copy(centre).addScaledVector(x, Math.cos(a) * rr).addScaledVector(z, -Math.sin(a) * rr * squash));
  }
  return out;
}

export interface TubeOptions {
  sides?: number;
  /** Width across the tube's second axis as a share of its first: a flattened vessel. */
  squash?: number;
  /** Closed with a rounded end, or left open. */
  start?: 'round' | 'open';
  end?: 'round' | 'open';
  /** The direction the tube's first axis leans to. */
  side?: THREE.Vector3;
}

/** A tube along `path`. Returns its rings of vertex ids. */
export function tube(s: Soup, path: readonly THREE.Vector3[], radius: (i: number, t: number) => number, paint: Painter, o: TubeOptions = {}): number[][] {
  const sides = o.sides ?? 6;
  const n = path.length;
  const rings: THREE.Vector3[][] = [];
  const side = new THREE.Vector3().copy(o.side ?? _u.set(1, 0, 0));
  const axis = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    axis.subVectors(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
    if (Math.abs(side.dot(axis)) > 0.95) side.set(axis.y, axis.z, axis.x);
    const rr = radius(i, n > 1 ? i / (n - 1) : 0);
    rings.push(ring(path[i]!, axis, side, sides, () => rr, o.squash ?? 1));
    // Carry the side along, so the tube does not twist.
    side.addScaledVector(axis, -side.dot(axis)).normalize();
  }
  const ids = loft(s, rings, paint);
  if (o.start !== 'open') {
    axis.subVectors(path[0]!, path[Math.min(1, n - 1)]!).normalize();
    _q.copy(path[0]!).addScaledVector(axis, radius(0, 0) * 0.6);
    fan(s, ids[0]!, _q, paint(_q, _pt, 0, -1), true);
  }
  if (o.end !== 'open') {
    axis.subVectors(path[n - 1]!, path[Math.max(0, n - 2)]!).normalize();
    _q.copy(path[n - 1]!).addScaledVector(axis, radius(n - 1, 1) * 0.6);
    fan(s, ids[n - 1]!, _q, paint(_q, _pt, n - 1, -1));
  }
  return ids;
}

/** Points along a smooth curve through `pts`. */
export function curve(pts: readonly THREE.Vector3[], n: number): THREE.Vector3[] {
  return new THREE.CatmullRomCurve3(pts as THREE.Vector3[], false, 'centripetal').getPoints(n);
}

/** A grid over a ball: `nu` round, `nv` pole to pole (top first). Positions come from `at(dir)`. */
export interface Ball { points: THREE.Vector3[]; tris: number[]; nu: number; nv: number }
export function ball(nu: number, nv: number, at: (dir: THREE.Vector3, out: THREE.Vector3) => void): Ball {
  const points: THREE.Vector3[] = [];
  const tris: number[] = [];
  const dir = new THREE.Vector3();
  // One vertex at each pole, rings between.
  dir.set(0, 1, 0);
  points.push(new THREE.Vector3()); at(dir, points[0]!);
  for (let v = 1; v < nv; v++) {
    const phi = (v / nv) * Math.PI;
    for (let u = 0; u < nu; u++) {
      const th = (u / nu) * Math.PI * 2;
      dir.set(Math.sin(phi) * Math.sin(th), Math.cos(phi), Math.sin(phi) * Math.cos(th));
      const p = new THREE.Vector3();
      at(dir, p);
      points.push(p);
    }
  }
  dir.set(0, -1, 0);
  const south = points.length;
  points.push(new THREE.Vector3()); at(dir, points[south]!);
  const id = (v: number, u: number) => 1 + (v - 1) * nu + (u % nu);
  for (let u = 0; u < nu; u++) tris.push(0, id(1, u), id(1, u + 1));
  for (let v = 1; v < nv - 1; v++) {
    for (let u = 0; u < nu; u++) {
      tris.push(id(v, u), id(v + 1, u), id(v + 1, u + 1));
      tris.push(id(v, u), id(v + 1, u + 1), id(v, u + 1));
    }
  }
  for (let u = 0; u < nu; u++) tris.push(south, id(nv - 1, u + 1), id(nv - 1, u));
  return { points, tris, nu, nv };
}

/** A closed lump: a ball whose every point `shape` may move (press flat where it was cut, dent, displace) and paint. */
export function blob(s: Soup, nu: number, nv: number, at: (dir: THREE.Vector3, out: THREE.Vector3) => void, paint: Painter): void {
  const b = ball(nu, nv, at);
  const ids = b.points.map((p, i) => s.add(p, paint(p, _pt, i, 0)));
  for (let i = 0; i < b.tris.length; i += 3) s.tri(ids[b.tris[i]!]!, ids[b.tris[i + 1]!]!, ids[b.tris[i + 2]!]!);
}

export interface ShellOptions {
  /** Triangles of the grid both faces share. */
  tris: readonly number[];
  /** The outside face, and the inside one: the same grid, moved in by the shell's thickness. */
  outer: readonly THREE.Vector3[];
  inner: readonly THREE.Vector3[];
  /** What is kept: positive at a vertex that stays. The cut runs where it crosses zero. */
  keep: readonly number[];
  paintOuter: Painter;
  /** Left out, the inside face is not drawn (it lies against something). */
  paintInner?: Painter;
  /**
   * The cut edge, from the outside face (`t` 0) to the inside (`t` 1), in `bands` strips. `rimAt` may move a point of the
   * edge (a broken edge is not flat).
   */
  paintRim: (p: THREE.Vector3, out: Paint, t: number, band: number) => Paint;
  bands?: number;
  rimAt?: (p: THREE.Vector3, t: number) => void;
  /** No edge is drawn where the two faces are further apart than this (a shell whose inside is not its outside moved in). */
  rimMax?: number;
  /** True for a triangle of the grid whose outside face is hidden under something and need not be drawn. */
  skipOuter?: (a: number, b: number, c: number) => boolean;
}

/**
 * A shell with thickness, cut along `keep = 0`: the outside face, the inside face, and the edge between them all the way
 * round the cut. The edge has its own vertices, so it reads as a hard break. Returns the cut's points on the outside face,
 * as pairs of ends, for hanging things off it.
 */
export function thickShell(s: Soup, o: ShellOptions): THREE.Vector3[][] {
  const { tris, outer, inner, keep } = o;
  const n = outer.length;
  const outId = new Int32Array(n).fill(-1);
  const inId = new Int32Array(n).fill(-1);
  // Vertices are made when a face first needs them: an outside face hidden under something leaves none behind.
  interface Crossing { a: number; o: number; i: number; po: THREE.Vector3; pi: THREE.Vector3 }
  const cross = new Map<number, Crossing>();
  const outOf = (v: number) => (outId[v]! >= 0 ? outId[v]! : (outId[v] = s.add(outer[v]!, o.paintOuter(outer[v]!, _pt, v, 0))));
  const inOf = (v: number) => (inId[v]! >= 0 ? inId[v]! : (inId[v] = s.add(inner[v]!, o.paintInner!(inner[v]!, _pt, v, 0))));
  const crossing = (a: number, b: number) => {
    const key = a < b ? a * n + b : b * n + a;
    let c = cross.get(key);
    if (!c) {
      const t = keep[a]! / (keep[a]! - keep[b]!);
      c = { a, o: -1, i: -1, po: new THREE.Vector3().lerpVectors(outer[a]!, outer[b]!, t), pi: new THREE.Vector3().lerpVectors(inner[a]!, inner[b]!, t) };
      cross.set(key, c);
    }
    return c;
  };
  const crossOut = (c: Crossing) => (c.o >= 0 ? c.o : (c.o = s.add(c.po, o.paintOuter(c.po, _pt, c.a, 1))));
  const crossIn = (c: Crossing) => (c.i >= 0 ? c.i : (c.i = s.add(c.pi, o.paintInner!(c.pi, _pt, c.a, 1))));
  const edges: { a: THREE.Vector3; b: THREE.Vector3; ai: THREE.Vector3; bi: THREE.Vector3 }[] = [];
  const polyO: number[] = [];
  const polyI: number[] = [];
  for (let f = 0; f < tris.length; f += 3) {
    const v = [tris[f]!, tris[f + 1]!, tris[f + 2]!];
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) continue;
    const k = v.map(x => keep[x]! > 0);
    if (!k[0] && !k[1] && !k[2]) continue;
    const hidden = o.skipOuter?.(v[0]!, v[1]!, v[2]!) ?? false;
    polyO.length = 0; polyI.length = 0;
    let exit: Crossing | null = null;
    let entry: Crossing | null = null;
    for (let e = 0; e < 3; e++) {
      const a = v[e]!, b = v[(e + 1) % 3]!;
      if (k[e]) {
        if (!hidden) polyO.push(outOf(a));
        if (o.paintInner) polyI.push(inOf(a));
      }
      if (k[e] !== k[(e + 1) % 3]) {
        const c = crossing(a, b);
        if (!hidden) polyO.push(crossOut(c));
        if (o.paintInner) polyI.push(crossIn(c));
        if (k[e]) exit = c; else entry = c;
      }
    }
    for (let j = 1; j + 1 < polyO.length; j++) s.tri(polyO[0]!, polyO[j]!, polyO[j + 1]!);
    for (let j = 1; j + 1 < polyI.length; j++) s.tri(polyI[0]!, polyI[j + 1]!, polyI[j]!);
    // Walking the kept piece anticlockwise it leaves by `exit` and comes back by `entry`: the cut runs exit to entry.
    if (exit && entry) edges.push({ a: exit.po, b: entry.po, ai: exit.pi, bi: entry.pi });
  }
  // The edge: strips from the outside face to the inside one, sharing vertices along the cut so it shades as one band.
  const bands = o.bands ?? 1;
  const rimIds = new Map<THREE.Vector3, number[]>();
  const column = (po: THREE.Vector3, pi: THREE.Vector3) => {
    let ids = rimIds.get(po);
    if (!ids) {
      ids = [];
      for (let b = 0; b <= bands; b++) {
        const t = b / bands;
        _p.lerpVectors(po, pi, t);
        o.rimAt?.(_p, t);
        // Two vertices where one band meets the next, so the layers do not smear into each other.
        ids.push(s.add(_p, o.paintRim(_p, _pt, t, b === 0 ? 0 : b - 1)));
        if (b > 0 && b < bands) ids.push(s.add(_p, o.paintRim(_p, _pt, t, b)));
      }
      rimIds.set(po, ids);
    }
    return ids;
  };
  for (const e of edges) {
    if (o.rimMax !== undefined && (e.a.distanceTo(e.ai) > o.rimMax || e.b.distanceTo(e.bi) > o.rimMax)) continue;
    const ca = column(e.a, e.ai), cb = column(e.b, e.bi);
    for (let b = 0; b < bands; b++) {
      const top = b === 0 ? 0 : b * 2, low = b * 2 + 1;
      // Faces away from what was kept.
      s.quad(cb[top]!, ca[top]!, ca[low]!, cb[low]!);
    }
  }
  return edges.map(e => [e.a, e.b]);
}

/** Triangles of a grid of `rows` by `cols` points (row by row), each row a closed loop if `wrap`. Row i+1 is above row i. */
export function gridTris(rows: number, cols: number, wrap: boolean): number[] {
  const t: number[] = [];
  for (let i = 0; i + 1 < rows; i++) {
    for (let j = 0; j < (wrap ? cols : cols - 1); j++) {
      const k = (j + 1) % cols;
      const a = i * cols + j, b = i * cols + k, c = (i + 1) * cols + k, d = (i + 1) * cols + j;
      t.push(a, b, c, a, c, d);
    }
  }
  return t;
}

/** A disc of rings round a centre point, facing up: `at(r 0..1, angle)` places each point. Returns the outer ring's ids. */
export function disc(s: Soup, nr: number, nu: number, at: (r: number, a: number, out: THREE.Vector3) => void, paint: Painter): number[] {
  at(0, 0, _p);
  const centre = s.add(_p, paint(_p, _pt, 0, 0));
  let last: number[] = [];
  for (let i = 1; i <= nr; i++) {
    const ids: number[] = [];
    for (let j = 0; j < nu; j++) {
      at(i / nr, (j / nu) * Math.PI * 2, _p);
      ids.push(s.add(_p, paint(_p, _pt, i, j)));
    }
    if (i === 1) for (let j = 0; j < nu; j++) s.tri(centre, ids[j]!, ids[(j + 1) % nu]!);
    else join(s, [last, ids], { flip: true });
    last = ids;
  }
  return last;
}

/** Brings in any three.js geometry, welded so it shades smooth, through `m`. */
export function bring(s: Soup, g: THREE.BufferGeometry, m: THREE.Matrix4 | null, paint: Painter, weld = 1e-4): void {
  const pos = g.getAttribute('position');
  const index = g.getIndex();
  const ids = new Map<string, number>();
  const map: number[] = [];
  const q = 1 / weld;
  for (let i = 0; i < pos.count; i++) {
    _p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
    const key = `${Math.round(_p.x * q)},${Math.round(_p.y * q)},${Math.round(_p.z * q)}`;
    let id = ids.get(key);
    if (id === undefined) {
      if (m) _p.applyMatrix4(m);
      id = s.add(_p, paint(_p, _pt, i, 0));
      ids.set(key, id);
    }
    map.push(id);
  }
  const count = index ? index.count : pos.count;
  for (let i = 0; i < count; i += 3) {
    const a = index ? index.getX(i) : i, b = index ? index.getX(i + 1) : i + 1, c = index ? index.getX(i + 2) : i + 2;
    s.tri(map[a]!, map[b]!, map[c]!);
  }
}

