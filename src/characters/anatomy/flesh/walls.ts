/**
 * The solid edges of an opened body (gore 13). `traceEdge` says where each layer stops; this gives every one of those
 * lines a real cross-section: a lip that rolls out over what is left of the surface, a face as deep as the layer is
 * thick, and a foot tucked back under it so that no eye ever gets behind it. Cloth is a thin torn hem, skin carries its
 * fat, muscle is a wall of bundles down to the bone, the meat between the ribs a thin sheet, and a broken rib a hollow
 * end with marrow in it. All of it is skinned with the weights of the mesh it was cut from.
 */
import * as THREE from 'three';
import { Part } from '../build';
import { patchNormals } from '../patchNormals';
import { FleshField, Layer, wave } from './field';
import { WEB_SUB } from './fieldGlsl';
import { gather, traceBand, traceEdge, type CutLoop, type CutPoint } from './trace';

/** What a vertex is made of, in `aFlesh.x`. */
export const Flesh = { hem: 0, under: 1, skin: 2, muscle: 3, web: 4, bone: 5, strand: 6 } as const;
const WEB_PART = Part.muscle + WEB_SUB * 8;

/** Metres of a 1.85 m man, before the wander along the edge: the spec's own targets. */
export const THICK = {
  hem: 0.0022,
  /** Skin with its fat: on the trunk, on a limb. */
  skin: 0.0125,
  limb: 0.0095,
  web: 0.0065,
  /** The most a muscle's wall is deep, whatever it is over. */
  muscle: 0.04,
} as const;

/** A wander round a closed line: whole waves only, so it meets itself. */
export function waver(length: number, seed: number, waves: readonly (readonly [number, number])[]): (s: number) => number {
  const w = waves.map(([size, share], i) => {
    const h = Math.sin(seed * (12.9898 + i * 3.17) + i * 78.233) * 43758.5453;
    return [Math.max(1, Math.round(length / size)) * 2 * Math.PI / length, (h - Math.floor(h)) * 6.2832, share] as const;
  });
  return s => {
    let v = 0;
    for (let i = 0; i < w.length; i++) { const q = w[i]!; v += wave(s * q[0] + q[1]) * q[2]; }
    return v;
  };
}
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** One working copy for every body: an edge is built from start to end of its own layers, and only what it used is kept. */
class Grow<T extends Float32Array | Uint8Array | Int8Array | Uint32Array> {
  length = 0;
  constructor(public data: T, private readonly make: (n: number) => T) {}
  room(n: number): void {
    if (this.length + n <= this.data.length) return;
    const next = this.make(Math.max(this.data.length * 2, this.length + n));
    next.set(this.data as never);
    this.data = next;
  }
  done(): T { return this.data.slice(0, this.length) as T; }
}
const floats = (n: number) => new Grow(new Float32Array(n), k => new Float32Array(k)), bytes = (n: number) => new Grow(new Uint8Array(n), k => new Uint8Array(k));

export class FleshBuilder {
  private readonly position = floats(9000);
  private readonly bones = bytes(12000);
  private readonly weights = floats(12000);
  private readonly flesh = floats(12000);
  private readonly tint = bytes(12000);
  private readonly paint = floats(9000);
  /** Which way his skin faces there: how it all swells with him round a hit, whatever way each fibre lies. */
  private readonly out = new Grow(new Int8Array(12000), k => new Int8Array(k));
  private readonly index = new Grow(new Uint32Array(24000), k => new Uint32Array(k));
  /** Whether what is being added swells round a hit: his skin and clothes do, what lies under them does not. */
  swells = true;
  /** The lines each layer was cut along, for whatever hangs from them (gore/flaps.ts). */
  readonly loops: { layer: number; loop: CutLoop }[] = [];
  count = 0;

  triangle(a: number, b: number, c: number): void {
    const x = this.index;
    x.room(3);
    x.data[x.length++] = a; x.data[x.length++] = b; x.data[x.length++] = c;
  }

  vertex(p: CutPoint, x: number, y: number, z: number, code: number, u: number, v: number, seed: number): number {
    const i = this.count++, a = i * 3, b = i * 4;
    this.position.room(3); this.bones.room(4); this.weights.room(4); this.flesh.room(4); this.tint.room(4); this.paint.room(3); this.out.room(4);
    this.position.length = this.paint.length = a + 3;
    this.bones.length = this.weights.length = this.flesh.length = this.tint.length = this.out.length = b + 4;
    const pos = this.position.data, bones = this.bones.data, weights = this.weights.data, flesh = this.flesh.data, tint = this.tint.data, paint = this.paint.data, out = this.out.data;
    pos[a] = x; pos[a + 1] = y; pos[a + 2] = z;
    for (let k = 0; k < 4; k++) { bones[b + k] = p.bones[k]!; weights[b + k] = p.weights[k]!; }
    paint[a] = p.uvx; paint[a + 1] = p.uvy; paint[a + 2] = p.atlas;
    out[b] = Math.round(p.nx * 127); out[b + 1] = Math.round(p.ny * 127); out[b + 2] = Math.round(p.nz * 127); out[b + 3] = this.swells ? 127 : 0;
    flesh[b] = code; flesh[b + 2] = v;
    if (code === Flesh.muscle || code === Flesh.web) {
      // Its grain is that of the muscle it was: the fibres run on through the torn face, and end in it where it was torn across.
      const bx = p.ny * p.fz - p.nz * p.fy, by = p.nz * p.fx - p.nx * p.fz, bz = p.nx * p.fy - p.ny * p.fx, deep = (x - p.x) * p.nx + (y - p.y) * p.ny + (z - p.z) * p.nz;
      flesh[b + 1] = x * bx + y * by + z * bz + deep * 0.8;
      flesh[b + 3] = x * p.fx + y * p.fy + z * p.fz;
      tint[b] = clamp(Math.abs(p.tx * p.fx + p.ty * p.fy + p.tz * p.fz) * 255, 0, 255);
      tint[b + 1] = tint[b + 2] = tint[b + 3] = 0;
      return i;
    }
    flesh[b + 1] = u; flesh[b + 3] = seed;
    tint[b] = clamp(p.r * 255, 0, 255); tint[b + 1] = clamp(p.g * 255, 0, 255); tint[b + 2] = clamp(p.b * 255, 0, 255); tint[b + 3] = p.kind;
    return i;
  }

  /** A profile swept round a loop: `at(i, out)` gives each station's metres into the hole and out of the body, and its `v`. */
  sweep(loop: CutLoop, code: number, stations: number, seed: number, at: (i: number, s: number, out: Float64Array) => void, sink = 0): void {
    const { points, closed } = loop, n = points.length, row = new Float64Array(stations * 3), first = this.count;
    for (let i = 0; i < n; i++) {
      const p = points[i]!;
      at(i, p.s, row);
      for (let k = 0; k < stations; k++) {
        const t = row[k * 3]!, o = row[k * 3 + 1]! - sink;
        this.vertex(p, p.x + p.tx * t + p.nx * o, p.y + p.ty * t + p.ny * o, p.z + p.tz * t + p.nz * o, code, p.s, row[k * 3 + 2]!, seed);
      }
    }
    for (let i = 0; i < (closed ? n : n - 1); i++) for (let k = 0; k + 1 < stations; k++) {
      const a = first + i * stations + k, b = first + ((i + 1) % n) * stations + k;
      this.triangle(a, b, a + 1); this.triangle(b, b + 1, a + 1);
    }
  }

  finish(): THREE.BufferGeometry | null {
    if (!this.index.length) return null;
    const g = new THREE.BufferGeometry(), n = this.count, faces = this.index.done();
    const position = this.position.done(), index = n > 65535 ? faces : Uint16Array.from(faces);
    const normal = new Float32Array(position.length);
    patchNormals(position, index, normal);
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(this.bones.done(), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(this.weights.done(), 4));
    g.setAttribute('aFlesh', new THREE.BufferAttribute(this.flesh.done(), 4));
    g.setAttribute('aTint', new THREE.BufferAttribute(this.tint.done(), 4));
    g.setAttribute('aOut', new THREE.BufferAttribute(this.out.done(), 4, true));
    g.setAttribute('aPaint', new THREE.BufferAttribute(this.paint.done(), 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  }
}

/** A torn hem: the cloth's own edge turned over, a couple of millimetres thick, frayed. */
function hem(b: FleshBuilder, loop: CutLoop, seed: number): void {
  const lift = waver(loop.length, seed, [[0.05, 0.5], [0.021, 0.35], [0.009, 0.25]]), pull = waver(loop.length, seed + 3, [[0.034, 0.5], [0.012, 0.5]]);
  const plate = loop.points[loop.points.length >> 1]!.kind === 2, small = clamp(loop.length / 0.3, 0.3, 1);
  const t = plate ? 0.0034 : THICK.hem * mix(0.6, 1, small);
  b.sweep(loop, Flesh.hem, 6, seed, (_i, s, o) => {
    const l = (plate ? 0.0015 : 0.0034 * small) * clamp(0.3 + lift(s), 0, 1.2), f = plate ? 0.001 : (0.0045 * pull(s) + 0.001) * small;
    o.set([-0.0045 * mix(0.5, 1, small), 0.0002, 0, -0.001 + f * 0.3, t * 0.7 + l, 0.25, 0.0022 + f, t * 0.45 + l, 0.45, 0.002 + f, -t * 0.4 + l * 0.5, 0.65, -0.002, -t, 0.85, -0.009, -t - 0.0015, 1]);
  });
}

/** Skin and the fat it carries. `sink` puts it under the cloth. */
function skin(b: FleshBuilder, loop: CutLoop, seed: number, sink: number): void {
  const small = clamp(loop.length / 0.34, 0.34, 1);
  const deep = waver(loop.length, seed, [[0.13, 0.4], [0.055, 0.35], [0.019, 0.25]]), curl = waver(loop.length, seed + 1, [[0.11, 0.6], [0.037, 0.4]]);
  const lobe = waver(loop.length, seed + 2, [[0.023, 0.6], [0.0135, 0.4]]);
  // Torn, not cut: in places it reaches in over the hole in a thick tongue, in others it is worn back to a thin lip.
  const reach = waver(loop.length, seed + 5, [[0.095, 0.6], [0.041, 0.4]]);
  b.sweep(loop, Flesh.skin, 9, seed, (i, s, o) => {
    const limb = loop.points[i]!.region > 1;
    const h = (limb ? THICK.limb : THICK.skin) * small * clamp(1 + 0.62 * deep(s), 0.42, 1.7);
    // Where it curls it stands off the body and rolls back over the skin that is left; a tongue droops under its own weight.
    const c = clamp(0.35 + 0.75 * curl(s), 0, 1) * 0.8 * h, f = lobe(s) * h * 0.18, q = clamp(reach(s) - 0.12, 0, 1);
    const g = q * q * (1.6 - 0.6 * q) * 0.032 * small, d = g * 0.45;
    o.set([
      -h * 0.75, 0.0007 + c * 0.22, 0,
      -h * 0.28 + g * 0.35, h * 0.15 + c, 0.1,
      h * 0.14 + g * 0.8, h * 0.11 + c * 0.9 - d * 0.5, 0.2,
      h * 0.34 + f * 0.4 + g, -h * 0.12 + c * 0.5 - d, 0.33,
      h * 0.46 + f + g * 0.97, -h * 0.4 + c * 0.2 - d, 0.5,
      h * 0.4 - f * 0.7 + g * 0.8, -h * 0.68 - d * 0.7, 0.67,
      h * 0.2 + f * 0.5 + g * 0.4, -h * 0.93 - d * 0.3, 0.82,
      -h * 0.35, -h * 1.12, 0.93,
      -h * 0.35 - 0.013, -h * 1.12 - 0.003, 1,
    ]);
  }, sink);
}

/** A wall of muscle, in bundles, from its own surface down to what it lies on. */
function muscle(b: FleshBuilder, loop: CutLoop, seed: number): void {
  const wide = loop.length / 6.283;
  const big = waver(loop.length, seed, [[0.14, 0.5], [0.055, 0.4]]), bundle = Math.max(3, Math.round(loop.length / 0.021)) * Math.PI / loop.length;
  const uneven = waver(loop.length, seed + 1, [[0.047, 0.5], [0.019, 0.35], [0.008, 0.15]]), hang = waver(loop.length, seed + 2, [[0.09, 0.55], [0.033, 0.45]]);
  b.sweep(loop, Flesh.muscle, 10, seed, (i, s, o) => {
    const p = loop.points[i]!;
    const d = Math.min(clamp(p.thick * 0.95, 0.009, THICK.muscle), wide * 0.75 + 0.004) * (1 + 0.2 * big(s));
    // Rounded bundles side by side, no two as wide, each torn off at its own length.
    const r = Math.abs(Math.sin(s * bundle + 1.9 * uneven(s))) ** 0.55, out = (0.0036 * r + 0.0044 * uneven(s)) * clamp(d / 0.018, 0.4, 1.3);
    const lip = clamp(hang(s) + 0.1, 0, 1) * d * 0.62, drop = lip * 0.3;
    o.set([
      -d * 0.45, -0.0008, 0,
      -d * 0.12, 0.0012 + out * 0.4, 0.07,
      d * 0.08 + out * 0.6 + lip * 0.45, 0.0002 + out * 0.3, 0.16,
      d * 0.17 + out + lip, -d * 0.18 - drop, 0.3,
      d * 0.15 + out * 1.1 + lip * 0.85, -d * 0.4 - drop, 0.45,
      d * 0.09 + out * 0.7 + lip * 0.3, -d * 0.57 - drop * 0.4, 0.58,
      d * 0.15 + out * 0.95, -d * 0.74, 0.72,
      d * 0.1 + out * 0.5, -d * 0.91, 0.85,
      -d * 0.12, -d * 1.04, 0.94,
      -d * 0.3 - 0.012, -d * 1.08, 1,
    ]);
  });
}

/** What is left between two ribs: a thin wet sheet with a torn, rounded edge. */
function web(b: FleshBuilder, loop: CutLoop, seed: number): void {
  const w = waver(loop.length, seed, [[0.026, 0.5], [0.011, 0.5]]);
  b.sweep(loop, Flesh.web, 6, seed, (_i, s, o) => {
    const t = THICK.web * (1 + 0.3 * w(s)), f = 0.0035 * w(s * 1.0);
    o.set([-0.005, 0.0008, 0, 0.0005 + f, t * 0.28, 0.2, 0.0032 + f, -t * 0.12, 0.45, 0.0028 + f, -t * 0.6, 0.65, -0.001, -t, 0.85, -0.009, -t - 0.001, 1]);
  });
}

/** A rib or breastbone broken off: a jagged ring of hard bone round a sunk, porous middle. */
function stub(b: FleshBuilder, loop: CutLoop, seed: number): void {
  const p = loop.points, n = p.length;
  if (loop.length > 0.16 || !loop.closed) return;
  let x = 0, y = 0, z = 0, tx = 0, ty = 0, tz = 0;
  for (const q of p) { x += q.x / n; y += q.y / n; z += q.z / n; }
  // Along the bone toward the part that has gone.
  for (const q of p) { tx += q.tx; ty += q.ty; tz += q.tz; }
  const l = Math.hypot(tx, ty, tz) || 1;
  tx /= l; ty /= l; tz /= l;
  const ragged = waver(loop.length, seed, [[0.014, 0.6], [0.0065, 0.5]]), first = b.count, rings = 4;
  for (let i = 0; i < n; i++) {
    const q = p[i]!, j = ragged(q.s) * 0.0042 + 0.0022;
    const at = (k: number, along: number) => [x + (q.x - x) * k + tx * along, y + (q.y - y) * k + ty * along, z + (q.z - z) * k + tz * along] as const;
    b.vertex(q, ...at(1.03, -0.002), Flesh.bone, q.s, 0, seed);
    b.vertex(q, ...at(0.97, j), Flesh.bone, q.s, 0.25, seed);
    b.vertex(q, ...at(0.68, j * 0.7), Flesh.bone, q.s, 0.55, seed);
    b.vertex(q, ...at(0.5, -0.0035), Flesh.bone, q.s, 0.8, seed);
  }
  const mid = b.vertex(p[0]!, x - tx * 0.0055, y - ty * 0.0055, z - tz * 0.0055, Flesh.bone, 0, 1, seed);
  for (let i = 0; i < n; i++) {
    const a = first + i * rings, c = first + ((i + 1) % n) * rings;
    for (let k = 0; k + 1 < rings; k++) { b.triangle(a + k, c + k, a + k + 1); b.triangle(c + k, c + k + 1, a + k + 1); }
    b.triangle(a + rings - 1, c + rings - 1, mid);
  }
}

/** Loose fibres standing out of a torn edge, each its own thin tapering cord with a droop. */
function threads(b: FleshBuilder, loop: CutLoop, seed: number, every: number, reach: number, thick: number, code: number, sink: number): void {
  const n = loop.points.length, count = Math.min(26, Math.floor(loop.length / every));
  for (let k = 0; k < count; k++) {
    const h = (j: number) => { const v = Math.sin((k + 1) * 127.1 + j * 311.7 + seed * 74.7) * 43758.5453; return v - Math.floor(v); };
    if (h(0) < 0.3) continue;
    const p = loop.points[Math.floor((k + h(1)) / count * n) % n]!, len = reach * (0.35 + h(2) * h(2)), r = thick * (0.6 + 0.7 * h(3));
    const sx = p.ny * p.tz - p.nz * p.ty, sy = p.nz * p.tx - p.nx * p.tz, sz = p.nx * p.ty - p.ny * p.tx, side = (h(4) - 0.5) * 1.3, up = 0.15 + h(5) * 0.7;
    const first = b.count, rows = 5;
    for (let i = 0; i < rows; i++) {
      const t = i / (rows - 1), w = r * (1 - t * 0.82), a = len * t, lift = a * up * (1 - t * 0.9) - sink - 0.001, drop = len * t * t * 0.55;
      const x = p.x + (p.tx + sx * side) * a + p.nx * lift, y = p.y + (p.ty + sy * side) * a + p.ny * lift - drop, z = p.z + (p.tz + sz * side) * a + p.nz * lift;
      for (let c = 0; c < 3; c++) {
        const g = c * 2.0944, ca = Math.cos(g) * w, sa = Math.sin(g) * w;
        b.vertex(p, x + sx * ca + p.nx * sa, y + sy * ca + p.ny * sa, z + sz * ca + p.nz * sa, code, t, c / 3, seed + k);
      }
    }
    for (let i = 0; i + 1 < rows; i++) for (let c = 0; c < 3; c++) {
      const a = first + i * 3 + c, d = first + i * 3 + (c + 1) % 3;
      b.triangle(a, d, a + 3); b.triangle(d, d + 3, a + 3);
    }
  }
}

const SKIN_UNDER = 0.0026;

/**
 * Everything solid round what `field` says is gone, a layer at a time: it stops after each so that the work can be spread
 * over a few frames. `skinG` is the body's own surface, `inner` what is under it; `far` leaves out what cannot be seen past
 * a few metres.
 */
export function* wallStages(b: FleshBuilder, skinG: THREE.BufferGeometry, inner: THREE.BufferGeometry | null, field: FleshField, hidden?: Uint8Array, far = false): Generator<void, void> {
  if (!field.any || !skinG.index) return;
  // Drawn as fine as each opening needs: a bullet's rim in 3 mm steps, a blown chest in 7.
  const fine = far ? 0.022 : 0.011, step = (scale: number) => (size: number) => clamp(0.0027 + size * 0.05, 0.0032, 0.0075) * scale * (far ? 2.2 : 1);
  const mat = skinG.attributes.aMat, clothed = (v: number) => (mat ? (Math.round(mat.getW(v) * 255) & 3) !== 0 : false);
  const tris = gather(skinG, field);
  if (!tris.length) return;
  let seed = Math.abs(field.sites[0]!.ph) % 97;
  const cloth = traceEdge(skinG, tris, field, { hidden, fine, outside: true, only: clothed, layer: () => Layer.cloth }, step(1.15));
  for (const loop of cloth) {
    // A strap or a buckle cut through leaves a stub, not a hem.
    if (loop.length < 0.035) continue;
    hem(b, loop, seed++);
    b.loops.push({ layer: Layer.cloth, loop });
    if (!far && loop.length > 0.1) threads(b, loop, seed, 0.028, 0.017, 0.0006, Flesh.hem, 0);
  }
  yield;
  // Skin under the shirt, bared round the hole in it.
  if (cloth.length) traceBand(skinG, tris, field, Layer.cloth, Layer.skin, 0.026, clothed, hidden, (p, q, r, fp, fq, fr) => {
    const put = (c: CutPoint, f: number) => b.vertex(c, c.x - c.nx * SKIN_UNDER, c.y - c.ny * SKIN_UNDER, c.z - c.nz * SKIN_UNDER, Flesh.under, c.x * 7 + c.z * 5, f, seed);
    const a = put(p, fp), d = put(q, fq), e = put(r, fr);
    b.triangle(a, d, e);
  });
  if (cloth.length) yield;
  for (const loop of traceEdge(skinG, tris, field, { hidden, fine, outside: true, layer: () => Layer.skin }, step(1))) {
    const covered = loop.points[0]!.kind !== 0;
    skin(b, loop, seed++, covered ? SKIN_UNDER : 0);
    b.loops.push({ layer: Layer.skin, loop });
    if (!far && loop.length > 0.07) threads(b, loop, seed, 0.03, Math.min(0.03, loop.length * 0.08), 0.0011, Flesh.strand, 0.004);
  }
  if (!inner?.index) return;
  yield;
  b.swells = false;
  const part = inner.attributes.aTint!, under = gather(inner, field);
  const is = (code: number) => (v: number) => part.getW(v) === code;
  for (const loop of traceEdge(inner, under, field, { hidden, fine, only: is(Part.muscle), layer: () => Layer.muscle }, step(1.1))) {
    muscle(b, loop, seed++);
    b.loops.push({ layer: Layer.muscle, loop });
    if (!far && loop.length > 0.09) threads(b, loop, seed, 0.028, Math.min(0.034, loop.length * 0.09), 0.0016, Flesh.strand, 0.006);
  }
  yield;
  for (const loop of traceEdge(inner, under, field, { hidden, fine, only: is(WEB_PART), layer: () => Layer.web }, step(1.1))) { web(b, loop, seed++); b.loops.push({ layer: Layer.web, loop }); }
  if (!far) for (const loop of traceEdge(inner, under, field, { hidden, fine: 0.0075, only: is(Part.bone), layer: () => Layer.bone }, () => 0.0042)) stub(b, loop, seed++);
}

export function buildWalls(skinG: THREE.BufferGeometry, inner: THREE.BufferGeometry | null, field: FleshField, hidden?: Uint8Array, far = false): FleshBuilder {
  const b = new FleshBuilder();
  for (const _ of wallStages(b, skinG, inner, field, hidden, far)) void _;
  return b;
}
