/**
 * How a parked car looks once it is hit (world/cars.ts decides what happens to it). Whole, it is triangles in the map's merged
 * meshes and costs what it always did. `cut` takes those same triangles, paint and baked shade included, divides them along the
 * panel gaps and into a grid fine enough to dent, and adds what a closed car hides: the cabin, the engine bay, the panels' backs.
 *
 * Every damaged car is drawn by one skinned mesh a material (`Pool`), so a car park full of wrecks is as many draws as one. A door, a
 * pane, a lamp or a wheel is a bone; a bone of size nothing is a part that has gone. Bullet holes, bare metal and soot are painted
 * in a small picture a car (`Marks`), so they go wherever the metal goes.
 */
import * as THREE from 'three';
import { Bones } from './furniture';
import { type Bucket, FACE, Geo, type Mat } from './kit/geo';
import { clip, FLOATS } from './structuralSkin';

export type CarBody = 'saloon' | 'estate' | 'van';

/** Some of the merged map's triangles, all of one material (`first`: the first index of the run). */
export interface MeshRun { bucket: Bucket; mat: Mat; first: number; count: number }

/** A car as the map drew it: where, and which triangles of the merged meshes are its own. */
export interface CarSpec {
  x: number; y: number; z: number; yaw: number;
  paint: readonly [number, number, number];
  body: CarBody;
  /** Height of the roof. */
  top: number;
  runs: (MeshRun & { glass: readonly [number, number] | null })[];
}

/** The parts. A pane goes with the door it is in; `k` is 0 for the -z side, 1 for +z. */
export const BONE = { body: 0, bonnet: 1, boot: 2, door: 3, bumperF: 7, bumperR: 8, wheel: 9, pane: 13, lamp: 21, glow: 25 } as const;
export const BONES = 26;
/** Panes: windscreen, rear, front doors, rear doors, rear quarters. */
export const PANES = 8;
/** The panel each pane is set in. */
export const PANE_IN = (i: number, body: CarBody): number => (i === 0 || i > 5 ? 0 : i === 1 ? (body === 'estate' ? BONE.boot : 0) : BONE.door + i - 2);

/** The materials a damaged car is drawn with. Red and yellow paint are the white with a tint: one draw instead of three. */
const MATS: readonly Mat[] = ['carPaint', 'rubber', 'steel', 'steelDark', 'paintWhite', 'screen', 'emissiveRed', 'emissiveOrange', 'print'];
/** What takes marks: the paint, and the lettering on it. */
const MARKED = (mat: Mat): boolean => mat === 'carPaint' || mat === 'print';
const RETINT: Partial<Record<Mat, readonly [number, number, number]>> = { paintRed: [0.69, 0.014, 0.013], paintYellow: [0.99, 0.51, 0.011] };

/** One material's share of a car, in the car's own frame. */
export interface CarPart {
  mat: Mat;
  /** Where each vertex was before anything bent it, and where it is now. */
  rest: Float32Array;
  p: Float32Array;
  n: Float32Array;
  uv: Float32Array;
  c: Uint8Array;
  bone: Uint8Array;
  /** Place in the car's picture of marks. */
  mark: Float32Array;
  idx: Uint32Array;
  /** Its first vertex in the pool. */
  at: number;
}

export interface CutCar {
  parts: CarPart[];
  /** Middle and half size of each bone's geometry. */
  box: THREE.Box3[];
}

class Writer {
  readonly v: number[] = [];
  readonly bone: number[] = [];
  readonly idx: number[] = [];
  private readonly shared = new Map<number, number>();
  vertex(src: ArrayLike<number>, o: number, bone: number, key = -1): number {
    const k = key < 0 ? -1 : key * BONES + bone, known = k < 0 ? undefined : this.shared.get(k);
    if (known !== undefined) return known;
    for (let i = 0; i < FLOATS; i++) this.v.push(src[o + i]!);
    this.bone.push(bone);
    if (k >= 0) this.shared.set(k, this.bone.length - 1);
    return this.bone.length - 1;
  }
}

// ---- the picture of marks -------------------------------------------------------------------------------------

const W = 256, H = 384;
/** Rows of the picture: the +z side, the -z side, the top, then nose and tail side by side. */
const ROWS = [0, 92, 184, 296, 384] as const;
/** The length and height of car the picture has room for. */
type Picture = readonly [long: number, tall: number];

/** The place in the picture of a point on a face looking along `n`, in pixels. */
function markAt([long, tall]: Picture, x: number, y: number, z: number, nx: number, ny: number, nz: number, out: { u: number; v: number }): 0 | 1 | 2 | 3 {
  const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
  const row = ay > ax && ay > az ? 2 : az >= ax ? (nz > 0 ? 0 : 1) : 3;
  const h = ROWS[row + 1]! - ROWS[row]! - 2;
  out.u = row === 3 ? (((z + 1.05) / 2.1) * 0.48 + (nx > 0 ? 0.01 : 0.51)) * W : ((x + long / 2) / long) * W;
  out.v = ROWS[row]! + 1 + Math.max(0, Math.min(1, row === 2 ? (z + 1.05) / 2.1 : y / tall)) * h;
  return row;
}
const _uv = { u: 0, v: 0 };

/** Two channels a pixel: how near the middle of a hole (a cone, so its edge stays sharp however large it is drawn), and soot. */
export class Marks {
  readonly texture: THREE.DataArrayTexture;
  private readonly data: Uint8Array;
  constructor(private readonly cars: readonly Picture[]) {
    this.data = new Uint8Array(W * H * 2 * cars.length);
    const t = this.texture = new THREE.DataArrayTexture(this.data, W, H, cars.length);
    t.format = THREE.RGFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.unpackAlignment = 1;
    t.needsUpdate = true;
  }

  private touched(car: number): void { this.texture.addLayerUpdate(car); this.texture.needsUpdate = true; }

  /** A round `across` metres wide at a point on the metal. */
  hole(car: number, at: THREE.Vector3, n: THREE.Vector3, across: number): void { this.stamp(car, 0, at, n, across * 2.7, 1); }

  /** A round through glass: a hole, spokes and a ring or two of crazing. */
  star(car: number, at: THREE.Vector3, n: THREE.Vector3, reach: number): void {
    this.stamp(car, 0, at, n, 0.075, 1);
    const size = this.cars[car]!, row = markAt(size, at.x, at.y, at.z, n.x, n.y, n.z, _uv), { u, v } = _uv, turn = Math.random() * 6.283;
    const mu = row === 3 ? 2.1 / (W * 0.48) : size[0] / W, mv = (row === 2 ? 2.1 : size[1]) / (ROWS[row + 1]! - ROWS[row]! - 2), base = car * W * H;
    const put = (x: number, y: number, s: number) => {
      const px = Math.floor(u + x / mu), py = Math.floor(v + y / mv);
      if (px < 0 || px >= W || py < ROWS[row]! || py >= ROWS[row + 1]!) return;
      const i = (base + py * W + px) * 2;
      this.data[i] = Math.max(this.data[i]!, s);
    };
    for (let k = 0; k < 9; k++) {
      const a = turn + (k / 9) * 6.283 + (Math.random() - 0.5) * 0.4, far = reach * (0.55 + Math.random() * 0.45);
      for (let r = 0; r < far; r += 0.008) put(Math.cos(a + r) * r, Math.sin(a + r) * r, 150 - (r / reach) * 45);
    }
    for (const r of [reach * 0.28, reach * 0.55]) for (let a = 0; a < 6.283; a += 0.008 / r) if (Math.sin(a * 5 + turn) > -0.35) put(Math.cos(a) * r, Math.sin(a) * r, 125);
    this.touched(car);
  }

  soot(car: number, at: THREE.Vector3, n: THREE.Vector3, reach: number, strength: number): void { this.stamp(car, 1, at, n, reach, strength); }

  private stamp(car: number, channel: 0 | 1, at: THREE.Vector3, n: THREE.Vector3, reach: number, strength: number): void {
    const size = this.cars[car]!, row = markAt(size, at.x, at.y, at.z, n.x, n.y, n.z, _uv), { u, v } = _uv;
    const mu = row === 3 ? 2.1 / (W * 0.48) : size[0] / W, mv = (row === 2 ? 2.1 : size[1]) / (ROWS[row + 1]! - ROWS[row]! - 2);
    const du = Math.ceil(reach / mu), dv = Math.ceil(reach / mv), base = car * W * H;
    for (let y = Math.max(ROWS[row]!, Math.floor(v - dv)); y <= Math.min(ROWS[row + 1]! - 1, v + dv); y++) {
      for (let x = Math.max(0, Math.floor(u - du)); x <= Math.min(W - 1, u + du); x++) {
        const d = Math.hypot((x + 0.5 - u) * mu, (y + 0.5 - v) * mv) / reach;
        if (d >= 1) continue;
        const i = (base + y * W + x) * 2 + channel, s = 255 * strength * (1 - d);
        if (s > this.data[i]!) this.data[i] = s;
      }
    }
    this.touched(car);
  }

  /** Burnt all over. */
  burn(car: number): void {
    const base = car * W * H * 2;
    for (let i = 1; i < W * H * 2; i += 2) this.data[base + i] = 255;
    this.touched(car);
  }

  clear(car: number): void { const n = W * H * 2; this.data.fill(0, car * n, (car + 1) * n); this.touched(car); }
  dispose(): void { this.texture.dispose(); }
}

/** The car's paint with its marks: holes, scraped metal round them, soot and burnt steel. */
function marked(source: THREE.MeshStandardMaterial, marks: THREE.Texture): THREE.MeshStandardMaterial {
  const m = source.clone(), hook = source.onBeforeCompile, key = source.customProgramCacheKey;
  m.defines = { ...source.defines };
  m.onBeforeCompile = function (this: unknown, shader, renderer) {
    hook.call(m, shader, renderer);
    shader.uniforms.opCarMarks = { value: marks };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 mark;\nvarying vec3 vMark;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMark = vec3(mark, floor(skinIndex.x / ${BONES}.0 + 0.001));`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vMark;
      uniform highp sampler2DArray opCarMarks;
      float opCarHash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 9437.1); }
      float opCarNoise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(opCarHash(i), opCarHash(i + vec2(1, 0)), f.x), mix(opCarHash(i + vec2(0, 1)), opCarHash(i + vec2(1, 1)), f.x), f.y);
      }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      vec2 opMark = texture(opCarMarks, vec3(vMark.xy, floor(vMark.z + 0.5))).rg;
      vec2 opMp = vMark.xy * vec2(${W}.0, ${H}.0);
      float opGrain = opCarNoise(opMp * 1.7) * 0.6 + opCarNoise(opMp * 4.3) * 0.4, opPatch = opCarNoise(opMp * 0.13) * 0.65 + opCarNoise(opMp * 0.43) * 0.35;
      float opHole = smoothstep(0.73, 0.79, opMark.r + (opGrain - 0.5) * 0.08);
      float opBare = smoothstep(0.46, 0.6, opMark.r + (opGrain - 0.5) * 0.34);
      float opSoot = smoothstep(0.12, 0.85, opMark.g + (opPatch - 0.5) * 0.5 * step(0.01, opMark.g));
      float opBurnt = smoothstep(0.93, 0.99, opMark.g);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.21, 0.22, 0.235) * (0.55 + 0.6 * opGrain), opBare * (1.0 - opBurnt * 0.7));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.012, 0.011, 0.011), opSoot * 0.93);
      // Where the paint has burnt off, thin grey ash with the first brown of rust worn into it.
      float opAsh = opCarNoise(opMp * 0.07) * 0.4 + opCarNoise(opMp * 0.31 + 5.0) * 0.3 + opGrain * 0.3;
      float opRust = opCarNoise(opMp * 0.11 + 17.0) * 0.45 + opCarNoise(opMp * 0.7 + 3.0) * 0.25 + opGrain * 0.3;
      diffuseColor.rgb += opBurnt * (vec3(0.034, 0.032, 0.031) * smoothstep(0.25, 0.85, opAsh) + vec3(0.03, 0.0125, 0.006) * smoothstep(0.4, 0.85, opRust));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.004), opHole);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.42, opBare), 0.93, max(opSoot, opHole));')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(mix(metalnessFactor, 0.85, opBare), 0.1, max(opSoot, opHole));');
  };
  m.customProgramCacheKey = () => `${key.call(source)}:car`;
  return m;
}

// ---- cutting a car up -----------------------------------------------------------------------------------------

/** What a closed car hides, in its own frame: floor, seats, dash, wheel, engine, radiator, the bars behind the bumpers. */
function inside(estate: boolean): Geo {
  const g = new Geo();
  const box = (mat: Mat, t: number, x: number, y: number, z: number, hx: number, hy: number, hz: number, bev = 0) => {
    g.use(mat).tint(t);
    if (bev) g.bevel(x, y, z, hx, hy, hz, bev); else g.box(x, y, z, hx, hy, hz, FACE.all);
  };
  box('rubber', 0.5, -0.1, 0.33, 0, 1.2, 0.025, 0.8);
  box('rubber', 0.4, 1.1, 0.6, 0, 0.02, 0.29, 0.8);
  box('rubber', 0.75, 0.86, 0.84, 0, 0.17, 0.09, 0.74, 0.05);
  box('steelDark', 0.5, 0.71, 0.88, 0, 0.012, 0.05, 0.2);
  for (const s of [-1, 1]) {
    const z = s * 0.37;
    box('rubber', 1, 0.16, 0.5, z, 0.25, 0.1, 0.23, 0.06);
    g.push(-0.12, 0.6, z, 0, 0.16);
    box('rubber', 1, 0, 0.26, 0, 0.07, 0.3, 0.22, 0.05);
    box('rubber', 0.8, 0, 0.64, 0, 0.045, 0.075, 0.12, 0.03);
    g.pop();
    box('steelDark', 0.4, 1.72, 0.62, s * 0.66, 0.11, 0.16, 0.11);
    box('rubber', 0.2, -2.15, 0.706, s * 0.54, 0.03, 0.08, 0.22);
  }
  // The wheel, on a column out of the dash.
  g.push(0.63, 0.92, -0.37, 0, 0.42);
  g.use('rubber').tint(0.45).tube(Array.from({ length: 13 }, (_, i) => [0, Math.cos(i * Math.PI / 6) * 0.175, Math.sin(i * Math.PI / 6) * 0.175]).flat(), 0.014, 5);
  g.box(0, 0, 0, 0.012, 0.02, 0.165);
  g.cyl(0, 0, 0, 0.2, 0, 0, 0.04, 0.05, 6);
  g.pop();
  box('rubber', 1, -0.7, 0.5, 0, 0.24, 0.1, 0.72, 0.06);
  g.push(-0.98, 0.58, 0, 0, 0.2);
  box('rubber', 1, 0, 0.26, 0, 0.08, 0.3, 0.7, 0.05);
  g.pop();
  box('rubber', 0.55, estate ? -1.55 : -1.62, 0.45, 0, 0.52, 0.02, 0.76);
  if (!estate) box('rubber', 0.6, -1.36, 0.9, 0, 0.32, 0.012, 0.7);
  // Under the bonnet.
  box('steelDark', 0.55, 1.5, 0.52, 0, 0.27, 0.16, 0.3, 0.03);
  box('steel', 0.6, 1.5, 0.71, 0, 0.22, 0.045, 0.17, 0.02);
  box('steelDark', 0.25, 1.62, 0.7, 0.45, 0.13, 0.09, 0.12, 0.02);
  box('rubber', 0.35, 1.32, 0.68, -0.55, 0.13, 0.1, 0.1, 0.015);
  box('steelDark', 0.3, 1.99, 0.56, 0, 0.03, 0.2, 0.66);
  g.use('rubber').tint(0.35).tube([1.72, 0.7, 0.1, 1.84, 0.76, 0.2, 1.97, 0.72, 0.3], 0.03, 6);
  for (const s of [-1, 1]) box('steelDark', 0.45, s * 2.07, 0.46, 0, 0.03, 0.06, 0.74);
  g.tint(1);
  return g;
}

/** The van's: a cab with a bench, a bulkhead, and what it was sent for, boxed and shelved. */
function insideVan(): Geo {
  const g = new Geo();
  const box = (mat: Mat, t: number, x: number, y: number, z: number, hx: number, hy: number, hz: number, bev = 0) => {
    g.use(mat).tint(t);
    if (bev) g.bevel(x, y, z, hx, hy, hz, bev); else g.box(x, y, z, hx, hy, hz, FACE.all);
  };
  box('rubber', 0.5, -0.1, 0.45, 0, 2.4, 0.03, 0.58);
  box('rubber', 0.5, 0, 0.45, 0, 1.2, 0.03, 0.93);
  box('rubber', 0.4, 1.95, 0.85, 0, 0.02, 0.4, 0.86);
  box('rubber', 0.75, 1.6, 1.12, 0, 0.24, 0.1, 0.84, 0.05);
  box('steelDark', 0.5, 1.37, 1.16, 0, 0.012, 0.06, 0.2);
  box('steelDark', 0.7, 0.14, 1.22, 0, 0.012, 0.76, 0.87);
  for (const [z, w] of [[-0.45, 0.27], [0.36, 0.44]] as const) {
    box('rubber', 1, 0.66, 0.76, z, 0.25, 0.1, w, 0.06);
    box('rubber', 0.6, 0.66, 0.57, z, 0.2, 0.1, w * 0.85);
    g.push(0.36, 0.84, z, 0, 0.1);
    box('rubber', 1, 0, 0.3, 0, 0.06, 0.32, w, 0.05);
    g.pop();
  }
  g.push(1.28, 1.2, -0.45, 0, 0.75);
  g.use('rubber').tint(0.45).tube(Array.from({ length: 13 }, (_, i) => [0, Math.cos(i * Math.PI / 6) * 0.2, Math.sin(i * Math.PI / 6) * 0.2]).flat(), 0.015, 5);
  g.box(0, 0, 0, 0.012, 0.022, 0.19);
  g.cyl(0, 0, 0, 0.3, 0, 0, 0.04, 0.05, 6);
  g.pop();
  // Racking down the far side, and the files.
  for (const y of [0.62, 1.1, 1.58]) {
    box('steelDark', 0.8, -1.25, y, -0.62, 1.2, 0.012, 0.24);
    for (let i = 0; i < 5; i++) if ((i * 7 + y * 100) % 4 > 0.7) { g.use('paintWhite').tint(0.36, 0.25, 0.14); g.box(-2.2 + i * 0.47, y + 0.17, -0.62, 0.19, 0.155, 0.17); }
  }
  for (const x of [-2.44, -0.06]) for (const z of [-0.84, -0.4]) box('steelDark', 0.8, x, 1.1, z, 0.018, 0.62, 0.018);
  g.use('paintWhite').tint(0.4, 0.28, 0.16).box(-1.9, 0.66, 0.4, 0.22, 0.18, 0.3);
  for (const s of [-1, 1]) {
    // Over the back wheels, and the lamps' backs.
    box('steelDark', 0.5, -1.7, 0.85, s * 0.76, 0.5, 0.03, 0.17);
    box('steelDark', 0.4, 2.34, 0.82, s * 0.68, 0.12, 0.09, 0.14);
    box('steelDark', 0.45, s * 2.42, 0.52, 0, 0.03, 0.07, 0.8);
  }
  box('steelDark', 0.55, 2.16, 0.72, 0, 0.17, 0.17, 0.32, 0.03);
  box('steel', 0.6, 2.14, 0.93, 0, 0.14, 0.04, 0.18, 0.02);
  box('rubber', 0.35, 2.12, 0.86, -0.58, 0.13, 0.1, 0.1, 0.015);
  box('steelDark', 0.3, 2.42, 0.76, 0, 0.03, 0.2, 0.5);
  g.tint(1);
  return g;
}

const span = (from: number, to: number, step: number): number[] => { const n = Math.round((to - from) / step); return Array.from({ length: n - 1 }, (_, i) => from + ((to - from) * (i + 1)) / n); };
const DOORS = [-1.01, -0.265, 0.98] as const, VAN_DOORS = [-0.98, 0.2, 1.26] as const;
const side = (z: number): number => (z > 0 ? 1 : 0);
type BoneOf = (mat: Mat, shell: boolean, glass: boolean, x: number, y: number, z: number, nx: number, ny: number, nz: number) => number;

/** The part a scrap of a car belongs to, by its middle and the way it faces. */
const carBone: BoneOf = (mat, shell, glass, x, y, z, nx, ny, nz) => {
  const k = side(z), az = Math.abs(z);
  if (glass) {
    if (Math.abs(nx) > 0.35) return BONE.pane + (x > 0 ? 0 : 1);
    return BONE.pane + (x > DOORS[1] ? 2 : x > DOORS[0] ? 4 : 6) + k;
  }
  if (!shell && az > 0.68 && Math.hypot(Math.abs(x) - 1.42, y - 0.352) < 0.43) return BONE.wheel + (x > 0 ? 0 : 2) + k;
  if (Math.abs(x) > 1.98 && y < 0.56) return x > 0 ? BONE.bumperF : BONE.bumperR;
  if (!shell && Math.abs(x) > 2.1 && y > 0.58 && az > 0.3 && mat !== 'rubber') return BONE.lamp + (x > 0 ? 0 : 2) + k;
  if (y > 0.34 && y < 1.07 && az > 0.76 && x > DOORS[0] - 0.01 && x < DOORS[2] && (!shell || Math.abs(nz) > 0.6)) return BONE.door + (x > DOORS[1] ? 0 : 2) + k;
  if (!shell) return BONE.body;
  if (ny > 0.8 && x > 1.12 && y < 0.93) return BONE.bonnet;
  if (x < -1.68 && y < 0.93 && ((y > 0.82 && Math.abs(nz) < 0.3) || (nx < -0.7 && y > 0.56 && az < 0.29))) return BONE.boot;
  return BONE.body;
};

/** A van's: cab doors, one sliding door on its +z side in the boot's place, and two doors across the back in the rear doors'. */
const vanBone: BoneOf = (mat, shell, glass, x, y, z, nx, ny, nz) => {
  const k = side(z), az = Math.abs(z);
  if (glass) return BONE.pane + (x < -2 ? 4 + k : nx > 0.35 ? 0 : 2 + k);
  const flank = az > 0.85 && y > 0.45 && y < 2.06 && (x < 1 || !shell || Math.abs(nz) > 0.85);
  if (!shell) {
    if (az > 0.66 && Math.hypot(Math.abs(x) - 1.7, y - 0.352) < 0.43) return BONE.wheel + (x > 0 ? 0 : 2) + k;
    if (Math.abs(x) > 2.42 && y < 0.68) return x > 0 ? BONE.bumperF : BONE.bumperR;
    if (Math.abs(x) > 2.4 && y < 1.3 && az > (x > 0 ? 0.45 : 0.8) && mat !== 'rubber') return BONE.lamp + (x > 0 ? 0 : 2) + k;
  }
  if (shell && ny > 0.8 && x > 1.95 && y < 1.21 && az < 0.86) return BONE.bonnet;
  if (x < -2.5 && az < 0.8 && y > 0.45 && y < 2.06) return BONE.door + 2 + k;
  if (flank && x > VAN_DOORS[1] && x < VAN_DOORS[2]) return BONE.door + k;
  if (flank && k && x > VAN_DOORS[0] && x < VAN_DOORS[1]) return BONE.boot;
  return BONE.body;
};

type V3 = readonly [number, number, number];
/** A panel: what it can take (`CarTuning`), its hinge and axis, and the way it leaves when the car goes up. Then how far it hangs open. */
type PanelPlan = readonly [bone: number, hp: 'bonnet' | 'boot' | 'door' | 'bumper', hinge: V3, axis: V3, way: 'lid' | 'door' | 'end', rests?: number];

/** Everything that differs from one body to the next, in the car's own frame: nose along +x, on the ground under its middle. */
export interface BodyPlan {
  /** Half its length and width, and its height as far as weight and blasts go. */
  x: number; z: number; h: number;
  /** Its two boxes: the lower one's middle height and half height, the upper one's middle, foot and half size, and what that is made of. */
  low: readonly [y: number, hy: number];
  cab: readonly [x: number, foot: number, hx: number, hz: number];
  glazed: boolean;
  /** Under it, for the weight: middle height and half size. */
  chassis: readonly [y: number, hx: number, hy: number, hz: number];
  wheel: { x: number; y: number; z: number };
  lamp: { x: number; y: number; z: number };
  engine: { x: number; y: number; /** A round ahead of this is in it. */ from: number };
  /** Metal above `from` comes down under a slab: the roof's box by `roof`, the metal by `metal`. */
  crush: { from: number; roof: number; metal: number };
  /** How far a blast throws it, a saloon being 1. */
  thrown: number;
  picture: Picture;
  /** Panes that look along the car. */
  screens: readonly number[];
  /** The panel gaps, and lines between them close enough for a dent to have a shape. Then the gaps alone. */
  lines: readonly [x: readonly number[], y: readonly number[], z: readonly number[]];
  gaps: readonly number[];
  bone: BoneOf;
  inside: () => Geo;
  /** The indicators, lit while the alarm sounds. */
  glow: readonly V3[];
  panels: readonly PanelPlan[];
}

const UP: V3 = [0, 1, 0], DOWN: V3 = [0, -1, 0], X: V3 = [1, 0, 0], BACK: V3 = [-1, 0, 0], Z: V3 = [0, 0, 1], AWAY: V3 = [0, 0, -1];
const saloon: BodyPlan = {
  x: 2.2, z: 0.92, h: 1.4, low: [0.54, 0.37], cab: [-0.24, 0.9, 1.1, 0.745], glazed: true, chassis: [0.18, 1.78, 0.17, 0.9],
  wheel: { x: 1.42, y: 0.352, z: 0.86 }, lamp: { x: 2.2, y: 0.68, z: 0.54 }, engine: { x: 1.5, y: 0.9, from: 1.1 },
  crush: { from: 0.8, roof: 0.36, metal: 0.34 }, thrown: 1, picture: [4.6, 1.65], screens: [0, 1],
  lines: [
    [-1.98, ...span(-1.98, -1.01, 0.19), -1.01, ...span(-1.01, -0.265, 0.19), -0.265, ...span(-0.265, 0.98, 0.18), 0.98, ...span(0.98, 1.98, 0.2), 1.98],
    [0.56, 0.7, 1.07, 1.24], [-0.62, -0.29, 0, 0.29, 0.62],
  ],
  gaps: DOORS, bone: carBone, inside: () => inside(false),
  glow: [[2.222, 0.65, 0.71], [-2.222, 0.67, 0.71]],
  panels: [
    [BONE.bonnet, 'bonnet', [1.15, 0.92, 0], Z, 'lid'], [BONE.boot, 'boot', [-1.72, 0.92, 0], AWAY, 'lid'],
    [BONE.door, 'door', [0.98, 0.6, -0.9], DOWN, 'door'], [BONE.door + 1, 'door', [0.98, 0.6, 0.9], UP, 'door'],
    [BONE.door + 2, 'door', [-0.265, 0.6, -0.9], DOWN, 'door'], [BONE.door + 3, 'door', [-0.265, 0.6, 0.9], UP, 'door'],
    [BONE.bumperF, 'bumper', [2.05, 0.5, 0.75], X, 'end'], [BONE.bumperR, 'bumper', [-2.05, 0.5, 0.75], BACK, 'end'],
  ],
};
export const BODIES: Readonly<Record<CarBody, BodyPlan>> = {
  saloon,
  estate: {
    ...saloon, cab: [-0.52, 0.9, 1.36, 0.745], inside: () => inside(true),
    panels: saloon.panels.map(p => (p[0] === BONE.boot ? [BONE.boot, 'boot', [-1.84, 1.49, 0], AWAY, 'lid'] : p)),
  },
  van: {
    x: 2.6, z: 0.99, h: 2.2, low: [0.63, 0.46], cab: [-0.5, 1.09, 2.1, 0.93], glazed: false, chassis: [0.2, 2.2, 0.19, 0.95],
    wheel: { x: 1.7, y: 0.352, z: 0.86 }, lamp: { x: 2.55, y: 0.86, z: 0.68 }, engine: { x: 2.15, y: 1.1, from: 1.6 },
    crush: { from: 1.05, roof: 0.72, metal: 0.68 }, thrown: 0.62, picture: [5.4, 2.4], screens: [0, 1, 4, 5],
    lines: [
      [-2.45, ...span(-2.45, -0.98, 0.24), ...VAN_DOORS, ...span(-0.98, 0.2, 0.24), ...span(0.2, 1.26, 0.22), ...span(1.26, 2.45, 0.24), 2.45].sort((a, b) => a - b),
      [0.45, 0.66, 0.84, 1.42, 1.62, 1.84], [-0.8, -0.4, 0, 0.4, 0.8],
    ],
    gaps: VAN_DOORS, bone: vanBone, inside: insideVan,
    glow: [[2.575, 0.86, 0.855], [-2.6, 0.9, 0.9]],
    panels: [
      [BONE.bonnet, 'bonnet', [2.02, 1.2, 0], Z, 'lid'], [BONE.boot, 'boot', [-0.4, 2.04, 0.92], BACK, 'door', 0.13],
      [BONE.door, 'door', [1.26, 1, -0.97], DOWN, 'door'], [BONE.door + 1, 'door', [1.26, 1, 0.97], UP, 'door'],
      [BONE.door + 2, 'door', [-2.59, 1, -0.8], DOWN, 'end'], [BONE.door + 3, 'door', [-2.59, 1, 0.8], UP, 'end'],
      [BONE.bumperF, 'bumper', [2.45, 0.5, 0.8], X, 'end'], [BONE.bumperR, 'bumper', [-2.5, 0.5, 0.8], BACK, 'end'],
    ],
  },
};
const cabins = new Map<CarBody, [cabin: Geo, glow: Geo]>();

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion();
const poly: [Float32Array, Float32Array] = [new Float32Array(FLOATS * 40), new Float32Array(FLOATS * 40)];

/** The car's own triangles, in its own frame and divided into parts. */
export function cut(spec: CarSpec): CutCar {
  const writers = new Map<Mat, Writer>();
  const writer = (mat: Mat) => { let w = writers.get(mat); if (!w) writers.set(mat, (w = new Writer())); return w; };
  const plan = BODIES[spec.body], van = spec.body === 'van', boneOf = plan.bone, [CUT_X, CUT_Y, CUT_Z] = plan.lines;
  const cos = Math.cos(spec.yaw), sin = Math.sin(spec.yaw);
  let salt = 0;
  for (const run of spec.runs) {
    const home = run.bucket.home;
    if (!home) continue;
    const g = home.mesh.geometry, get = (k: string) => (g.getAttribute(k) as THREE.BufferAttribute).array;
    const p = get('position'), n = get('normal'), uv = get('uv'), c = get('color'), idx = g.index!.array, start = startOf(run);
    const tint = RETINT[run.mat], mat: Mat = tint ? 'paintWhite' : run.mat, w = writer(mat), back = writer('rubber');
    const base = salt++ << 20;
    const put = (dst: Float32Array, k: number, i: number) => {
      const o = k * FLOATS, x = p[i * 3]! - spec.x, z = p[i * 3 + 2]! - spec.z, nx = n[i * 3]!, nz = n[i * 3 + 2]!;
      dst[o] = x * cos - z * sin; dst[o + 1] = p[i * 3 + 1]! - spec.y; dst[o + 2] = x * sin + z * cos;
      dst[o + 3] = nx * cos - nz * sin; dst[o + 4] = n[i * 3 + 1]!; dst[o + 5] = nx * sin + nz * cos;
      dst[o + 6] = uv[i * 2]!; dst[o + 7] = uv[i * 2 + 1]!;
      for (let j = 0; j < 4; j++) dst[o + 8 + j] = c[i * 4 + j]! * (tint && j < 3 ? tint[j]! : 1);
    };
    const divide = (n0: number, axis: 0 | 1 | 2, lines: readonly number[], then: (n: number) => void) => {
      // What is left after each line stays in poly[0]; the slice before it goes on.
      let m = n0;
      for (const at of lines) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < m; i++) { const v = poly[0][i * FLOATS + axis]!; lo = Math.min(lo, v); hi = Math.max(hi, v); }
        if (at <= lo + 1e-3 || at >= hi - 1e-3) continue;
        const e: [number, number, number] = [0, 0, 0]; e[axis] = 1;
        const cutOff = clip(poly[0], m, poly[1], ...e, at), kept = poly[0].slice(0, m * FLOATS), slice = poly[1].slice(0, cutOff * FLOATS);
        poly[0].set(slice);
        then(cutOff);
        poly[0].set(kept);
        m = clip(poly[0], m, poly[1], -e[0], -e[1], -e[2], -at);
        poly[0].set(poly[1].subarray(0, m * FLOATS));
      }
      then(m);
    };
    for (let t = start; t < start + run.count; t += 3) {
      for (let k = 0; k < 3; k++) put(poly[0], k, idx[t + k]!);
      const v = poly[0], glass = !!run.glass && t - start >= run.glass[0] && t - start < run.glass[1];
      const mid = (o: number, m = 3) => { let s = 0; for (let k = 0; k < m; k++) s += v[k * FLOATS + o]!; return s / m; };
      // The shell is what the panels are cut from: the pillars and mirrors in the same paint keep their shape.
      const wide = Math.max(Math.abs(v[0]! - v[FLOATS]!), Math.abs(v[FLOATS]! - v[2 * FLOATS]!), Math.abs(v[0]! - v[2 * FLOATS]!));
      // A van's is drawn first, before its glass. Lettering goes with the metal it is on.
      const ink = run.mat === 'print', shell = van ? ink || (run.mat === 'carPaint' && t - start < run.glass![0]) : run.mat === 'carPaint' && !glass && ((mid(1) < 0.93 || mid(1) > spec.top - 0.06) && (wide > 0.2 || Math.abs(mid(0)) > 1.6 || mid(1) > 1.3) || (Math.abs(v[4]!) < 0.6 && mid(1) < 0.93));
      const emit = (m: number) => {
        if (m < 3) return;
        const bone = boneOf(run.mat, shell, glass, mid(0, m), mid(1, m), mid(2, m), v[3]!, v[4]!, v[5]!);
        const first = w.bone.length;
        for (let k = 0; k < m; k++) w.vertex(v, k * FLOATS, bone);
        for (let k = 1; k < m - 1; k++) w.idx.push(first, first + k, first + k + 1);
        if (!shell || ink || bone === BONE.bumperF || bone === BONE.bumperR) return;
        // The metal's other side, dull and dark, for when the panel is open or gone.
        const under = back.bone.length;
        for (let k = 0; k < m; k++) {
          const o = k * FLOATS;
          for (let j = 0; j < 3; j++) { v[o + j]! -= v[o + 3 + j]! * 0.022; v[o + 3 + j]! *= -1; }
          for (let j = 0; j < 3; j++) v[o + 8 + j] = 120;
          back.vertex(v, o, bone);
        }
        for (let k = 1; k < m - 1; k++) back.idx.push(under, under + k + 1, under + k);
      };
      const gaps = !shell && !glass && Math.abs(mid(2)) > 0.76 && mid(1) > 0.36 && (van || mid(1) < 0.93) && wide > 0.4;
      if (shell) divide(3, 0, CUT_X, m => divide(m, 1, CUT_Y, m2 => divide(m2, 2, CUT_Z, emit)));
      else if (gaps || (!van && glass && Math.abs(v[5]!) > 0.35)) divide(3, 0, plan.gaps, emit);
      else {
        const bone = boneOf(run.mat, false, glass, mid(0), mid(1), mid(2), v[3]!, v[4]!, v[5]!);
        for (let k = 0; k < 3; k++) w.idx.push(w.vertex(v, k * FLOATS, bone, base + idx[t + k]!));
      }
    }
  }
  if (!cabins.has(spec.body)) {
    const glow = new Geo();
    glow.use('emissiveOrange').tint(1);
    for (const s of [-1, 1]) for (const [x, y, z] of plan.glow) glow.box(x, y, s * z, 0.008, 0.042, 0.045);
    cabins.set(spec.body, [plan.inside(), glow]);
  }
  const [cabin, glow] = cabins.get(spec.body)!;
  const extra = (geo: Geo, bone: number) => {
    for (const b of geo.buckets.values()) {
      const w = writer(b.mat), first = w.bone.length, v = new Float32Array(FLOATS);
      for (let i = 0; i < b.nv; i++) {
        v.set(b.p.subarray(i * 3, i * 3 + 3)); v.set(b.n.subarray(i * 3, i * 3 + 3), 3); v.set(b.uv.subarray(i * 2, i * 2 + 2), 6); v.set(b.c.subarray(i * 4, i * 4 + 4), 8);
        w.vertex(v, 0, bone);
      }
      for (let i = 0; i < b.ni; i++) w.idx.push(first + b.idx[i]!);
    }
  };
  extra(cabin, BONE.body);
  extra(glow, BONE.glow);

  const box = Array.from({ length: BONES }, () => new THREE.Box3());
  const parts: CarPart[] = [];
  for (const [mat, w] of writers) {
    const n = w.bone.length;
    const part: CarPart = {
      mat, rest: new Float32Array(n * 3), p: new Float32Array(n * 3), n: new Float32Array(n * 3), uv: new Float32Array(n * 2), c: new Uint8Array(n * 4),
      bone: Uint8Array.from(w.bone), mark: new Float32Array(MARKED(mat) ? n * 2 : 0), idx: Uint32Array.from(w.idx), at: 0,
    };
    for (let i = 0; i < n; i++) {
      const o = i * FLOATS;
      for (let j = 0; j < 3; j++) { part.rest[i * 3 + j] = part.p[i * 3 + j] = w.v[o + j]!; part.n[i * 3 + j] = w.v[o + 3 + j]!; }
      part.uv[i * 2] = w.v[o + 6]!; part.uv[i * 2 + 1] = w.v[o + 7]!;
      for (let j = 0; j < 4; j++) part.c[i * 4 + j] = Math.min(255, Math.round(w.v[o + 8 + j]!));
      box[w.bone[i]!]!.expandByPoint(_a.set(w.v[o]!, w.v[o + 1]!, w.v[o + 2]!));
      if (MARKED(mat)) {
        markAt(plan.picture, w.v[o]!, w.v[o + 1]!, w.v[o + 2]!, w.v[o + 3]!, w.v[o + 4]!, w.v[o + 5]!, _uv);
        part.mark[i * 2] = _uv.u / W; part.mark[i * 2 + 1] = _uv.v / H;
      }
    }
    parts.push(part);
  }
  return { parts, box };
}

/** Where a run starts in the finished mesh: the building's skin may have moved it, but keeps it in one piece. */
export function startOf(run: MeshRun): number {
  const home = run.bucket.home!;
  return Math.max(0, home.mesh.geometry.index!.array.indexOf(run.first + home.at));
}

/** Switches triangles off in the merged map. Returns what to call to have them back. */
export function switchOff(runs: readonly MeshRun[]): () => void {
  const back = runs.filter(r => r.bucket.home).map(run => {
    const mesh = run.bucket.home!.mesh, index = mesh.geometry.index!, start = startOf(run), was = index.array.slice(start, start + run.count);
    const lines = mesh.userData.lines as { index: THREE.BufferAttribute; start: number; base: number } | undefined;
    const set = (on: boolean) => {
      if (on) index.array.set(was as never, start); else index.array.fill(0, start, start + run.count);
      index.addUpdateRange(start, run.count);
      index.needsUpdate = true;
      if (!lines) return;
      for (let i = 0; i < run.count; i++) lines.index.array[lines.start + start + i] = lines.base + (on ? was[i]! : 0);
      lines.index.needsUpdate = true;
    };
    set(false);
    return () => set(true);
  });
  return () => { for (const f of back) f(); };
}

// ---- drawing --------------------------------------------------------------------------------------------------

const ATTRS = [['position', 3, 'p'], ['normal', 3, 'n'], ['uv', 2, 'uv'], ['color', 4, 'c']] as const;

/** One material's mesh for every damaged car. It grows with them. */
class Pool {
  readonly mesh: THREE.SkinnedMesh;
  private nv = 0;
  private ni = 0;
  constructor(readonly mat: Mat, material: THREE.Material, bones: Bones, root: THREE.Group) {
    this.mesh = new THREE.SkinnedMesh(this.geometry(4, 6), material);
    this.mesh.name = `cars:${mat}`;
    this.mesh.matrixAutoUpdate = this.mesh.frustumCulled = this.mesh.visible = false;
    this.mesh.castShadow = mat === 'carPaint' || mat === 'rubber';
    this.mesh.receiveShadow = !mat.startsWith('emissive') && mat !== 'screen';
    this.mesh.userData.staticShadow = true;
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 500);
    this.mesh.bind(bones, new THREE.Matrix4());
    root.add(this.mesh);
  }

  private geometry(nv: number, ni: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of ATTRS) g.setAttribute(name, new THREE.BufferAttribute(name === 'color' ? new Uint8Array(nv * size) : new Float32Array(nv * size), size, name === 'color'));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(nv * 4), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(nv * 4), 4, true));
    if (MARKED(this.mat)) g.setAttribute('mark', new THREE.BufferAttribute(new Float32Array(nv * 2), 2));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(ni), 1));
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 500);
    return g;
  }

  private array(name: string): Float32Array { return (this.mesh.geometry.getAttribute(name) as THREE.BufferAttribute).array as Float32Array; }

  add(part: CarPart, car: number): void {
    const n = part.bone.length, old = this.mesh.geometry;
    if (this.nv + n > old.getAttribute('position').count || this.ni + part.idx.length > old.index!.count) {
      // Room for this one and as many again, at least four.
      const g = this.geometry(Math.max(n * 4, (this.nv + n) * 2), Math.max(part.idx.length * 4, (this.ni + part.idx.length) * 2));
      for (const name of Object.keys(g.attributes)) (g.getAttribute(name) as THREE.BufferAttribute).array.set((old.getAttribute(name) as THREE.BufferAttribute).array);
      g.index!.array.set(old.index!.array);
      this.mesh.geometry = g;
      old.dispose();
    }
    part.at = this.nv;
    for (const [name, size, key] of ATTRS) { this.array(name).set(part[key], this.nv * size); this.send(name, part, 0, n); }
    const bone = this.array('skinIndex'), weight = this.array('skinWeight');
    for (let i = 0; i < n; i++) { bone[(this.nv + i) * 4] = car * BONES + part.bone[i]!; weight[(this.nv + i) * 4] = 255; }
    this.send('skinIndex', part, 0, n); this.send('skinWeight', part, 0, n);
    if (part.mark.length) { this.array('mark').set(part.mark, this.nv * 2); this.send('mark', part, 0, n); }
    const index = this.mesh.geometry.index!;
    for (let i = 0; i < part.idx.length; i++) index.array[this.ni + i] = this.nv + part.idx[i]!;
    index.addUpdateRange(this.ni, part.idx.length);
    index.needsUpdate = true;
    this.nv += n; this.ni += part.idx.length;
    this.mesh.geometry.setDrawRange(0, this.ni);
    this.mesh.visible = true;
  }

  /** Copies vertices `from` to `to` of a part's own arrays to the ones drawn. */
  update(part: CarPart, name: 'position' | 'normal' | 'color', from: number, to: number): void {
    const src = name === 'position' ? part.p : name === 'normal' ? part.n : part.c, size = name === 'color' ? 4 : 3;
    this.array(name).set(src.subarray(from * size, to * size), (part.at + from) * size);
    this.send(name, part, from, to);
  }

  private send(name: string, part: CarPart, from: number, to: number): void {
    const a = this.mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
    if (a.updateRanges.length > 24) { a.clearUpdateRanges(); a.addUpdateRange(0, this.nv * a.itemSize); } else a.addUpdateRange((part.at + from) * a.itemSize, (to - from) * a.itemSize);
    a.needsUpdate = true;
  }

  clear(): void { this.nv = this.ni = 0; this.mesh.geometry.setDrawRange(0, 0); this.mesh.visible = false; }
}

export interface Struck { point: THREE.Vector3; normal: THREE.Vector3; bone: number; distance: number }

export class CarSkin {
  readonly root = new THREE.Group();
  readonly bones: Bones;
  readonly marks: Marks;
  private readonly pools = new Map<Mat, Pool>();

  private readonly count: number;

  constructor(specs: readonly CarSpec[], material: (m: Mat) => THREE.Material) {
    const count = this.count = specs.length;
    this.root.name = 'cars';
    this.root.matrixAutoUpdate = false;
    this.bones = new Bones(count * BONES);
    this.marks = new Marks(specs.map(s => BODIES[s.body].picture));
    for (const mat of MATS) {
      const m = material(mat);
      this.pools.set(mat, new Pool(mat, MARKED(mat) && m instanceof THREE.MeshStandardMaterial ? marked(m, this.marks.texture) : m, this.bones, this.root));
    }
  }

  get draws(): number { return [...this.pools.values()].filter(p => p.mesh.visible).length; }

  add(id: number, car: CutCar): void { for (const p of car.parts) this.pools.get(p.mat)!.add(p, id); }

  /** The first thing a ray meets on a car, everything in the car's frame. `gone` says which bones are not there. */
  ray(car: CutCar, from: THREE.Vector3, dir: THREE.Vector3, far: number, gone: (bone: number) => boolean, out: Struck): boolean {
    out.distance = far;
    let hit = false;
    for (const { p, idx, bone } of car.parts) {
      for (let t = 0; t < idx.length; t += 3) {
        const i = idx[t]! * 3, j = idx[t + 1]! * 3, k = idx[t + 2]! * 3;
        const ax = p[i]!, ay = p[i + 1]!, az = p[i + 2]!, ux = p[j]! - ax, uy = p[j + 1]! - ay, uz = p[j + 2]! - az, vx = p[k]! - ax, vy = p[k + 1]! - ay, vz = p[k + 2]! - az;
        const qx = dir.y * vz - dir.z * vy, qy = dir.z * vx - dir.x * vz, qz = dir.x * vy - dir.y * vx, det = ux * qx + uy * qy + uz * qz;
        if (det < 1e-9) continue;
        const sx = from.x - ax, sy = from.y - ay, sz = from.z - az, a = sx * qx + sy * qy + sz * qz;
        if (a < 0 || a > det) continue;
        const rx = sy * uz - sz * uy, ry = sz * ux - sx * uz, rz = sx * uy - sy * ux, b = dir.x * rx + dir.y * ry + dir.z * rz;
        if (b < 0 || a + b > det) continue;
        const d = (vx * rx + vy * ry + vz * rz) / det;
        if (d <= 0 || d >= out.distance || bone[idx[t]!] === BONE.glow || gone(bone[idx[t]!]!)) continue;
        out.distance = d; out.bone = bone[idx[t]!]!; hit = true;
        out.normal.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
      }
    }
    if (hit) { out.normal.normalize(); out.point.copy(dir).multiplyScalar(out.distance).add(from); }
    return hit;
  }

  /**
   * Bends the metal: `move` is given where a vertex was built and where it is, and changes the second. Faces that moved are lit by
   * their new slope. Every vertex at one place moves alike, so nothing opens.
   */
  bend(car: CutCar, move: (rest: THREE.Vector3, now: THREE.Vector3) => boolean): void {
    for (const part of car.parts) {
      const { rest, p, n, idx, bone } = part, flat = part.mat === 'carPaint' || part.mat === 'rubber';
      let lo = Infinity, hi = -1;
      const touched = flat ? new Uint8Array(bone.length) : null;
      for (let i = 0; i < bone.length; i++) {
        if (bone[i]! >= BONE.wheel && bone[i]! < BONE.pane) continue;
        _a.fromArray(rest, i * 3); _b.fromArray(p, i * 3);
        if (!move(_a, _b)) continue;
        _b.toArray(p, i * 3);
        lo = Math.min(lo, i); hi = i;
        if (touched) touched[i] = 1;
      }
      if (hi < 0) continue;
      const pool = this.pools.get(part.mat)!;
      pool.update(part, 'position', lo, hi + 1);
      if (!touched) continue;
      for (let t = 0; t < idx.length; t += 3) {
        const i = idx[t]!, j = idx[t + 1]!, k = idx[t + 2]!;
        if (!touched[i] && !touched[j] && !touched[k]) continue;
        _a.fromArray(p, i * 3); _b.fromArray(p, j * 3).sub(_a); _c.fromArray(p, k * 3).sub(_a);
        _n.crossVectors(_b, _c);
        if (_n.lengthSq() < 1e-12) continue;
        _n.normalize();
        for (const v of [i, j, k]) { _n.toArray(n, v * 3); lo = Math.min(lo, v); hi = Math.max(hi, v); }
      }
      pool.update(part, 'normal', lo, hi + 1);
    }
  }

  /** Everything that is not painted metal goes black. */
  char(car: CutCar): void {
    for (const part of car.parts) {
      if (part.mat === 'carPaint') continue;
      for (let i = 0; i < part.bone.length; i++) {
        const ash = part.bone[i]! >= BONE.wheel && part.bone[i]! < BONE.pane ? 0.22 : 0.14 + 0.1 * Math.abs(Math.sin(i * 12.9898));
        for (let j = 0; j < 3; j++) part.c[i * 4 + j]! *= ash;
      }
      this.pools.get(part.mat)!.update(part, 'color', 0, part.bone.length);
    }
  }

  clear(): void { for (const p of this.pools.values()) p.clear(); for (let i = 0; i < this.count; i++) this.marks.clear(i); }
  dispose(): void { this.bones.dispose(); this.marks.dispose(); for (const p of this.pools.values()) p.mesh.geometry.dispose(); }
}
export const turnOf = (yaw: number, out = _q): THREE.Quaternion => out.setFromAxisAngle(_a.set(0, 1, 0), yaw);
