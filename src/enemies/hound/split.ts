/**
 * The Graft-Hound torn in two from the mouth back (`houndJawRip`, scene.ts). The gore slicer cuts on a flat plane, which
 * would take the teeth and the legs with it, so this follows the animal instead: between the teeth, through the hinge of
 * the jaw, over the shoulders and out under the tail. Each half keeps its skin weights and gets a skeleton of its own, so
 * the two bend apart joint by joint, and goes on as an ordinary ragdoll corpse when it is thrown (`GoreSystem.dropTorn`).
 */
import * as THREE from 'three';
import { HoundBone as B, houndRig, type BoneDef, type RigDef } from '../../characters/rig';
import type { CharacterInstance, TornPiece } from '../../core/contracts';
import { clamp, smoothstep } from '../../core/math';
import { makeSliceSkeleton } from '../../gore/sliced';

const V = THREE.Vector3;
/** Where the tear runs, in the model's own space: height by station along the body, tail to jaw hinge. */
const LINE: readonly (readonly [z: number, y: number])[] = [
  [-0.72, 0.700], [-0.5, 0.712], [-0.2, 0.690], [0, 0.700], [0.25, 0.738], [0.45, 0.712], [0.6, 0.690], [0.75, 0.615], [0.86, 0.537],
];
const TAIL = -0.66, HINGE = 0.86;
const BONES = 21;

function ragged(x: number, z: number): number {
  const fade = 1 - smoothstep(0.74, HINGE, z);
  return fade * (0.013 * Math.sin(31 * z + 5 * x) + 0.010 * Math.sin(67 * z - 13 * x + 1) + 0.007 * Math.sin(143 * z + 29 * x));
}

function tearHeight(x: number, z: number): number {
  let i = 1;
  while (i < LINE.length - 1 && LINE[i]![0] < z) i++;
  const [z0, y0] = LINE[i - 1]!, [z1, y1] = LINE[i]!;
  return y0 + (y1 - y0) * smoothstep(z0, z1, z) + ragged(x, z);
}

/** Upper half: what hangs off a missing limb or the jaw rides the bone it grew from. */
const UPPER_BONE = Array.from({ length: BONES }, (_, b) => b === B.jaw ? B.head : b >= B.upperFL && b <= B.pawFR ? B.chest : b >= B.thighBL && b <= B.pawBR ? B.pelvis : b);

/** What a ragdolled half rests on: half a trunk is half as deep, and its middle is off the spine. */
function halfRig(upper: boolean): RigDef {
  const full = houndRig(upper ? 'hound.upper' : 'hound.lower');
  const rest: Record<number, BoneDef['collider']> = upper ? {
    [B.pelvis]: { from: [0, 0.11, 0], to: [0, 0.11, 0.28], radius: 0.085 },
    [B.spine]: { from: [0, 0.14, 0], to: [0, 0.15, 0.28], radius: 0.10 },
    [B.chest]: { from: [0, 0.19, 0], to: [0, 0.17, 0.26], radius: 0.15 },
    [B.neck]: { from: [0, 0.07, 0], to: [0, -0.02, 0.24], radius: 0.08 },
    [B.head]: { from: [0, 0.02, 0.02], to: [0, -0.03, 0.24], radius: 0.08 },
  } : {
    [B.pelvis]: { from: [0, -0.03, 0], to: [0, -0.04, 0.28], radius: 0.085 },
    [B.spine]: { from: [0, -0.08, 0], to: [0, -0.09, 0.28], radius: 0.10 },
    [B.chest]: { from: [0, -0.12, 0], to: [0, -0.12, 0.26], radius: 0.13 },
    [B.neck]: { from: [0, -0.09, 0], to: [0, -0.15, 0.22], radius: 0.06 },
    [B.head]: { from: [0, -0.08, 0.03], to: [0, -0.13, 0.22], radius: 0.05 },
  };
  return { ...full, bones: full.bones.map((b, i) => rest[i] ? { ...b, collider: rest[i]! } : b) };
}
const RIG = [halfRig(true), halfRig(false)] as const;
const mask = (upper: boolean): Uint8Array =>
  Uint8Array.from({ length: BONES }, (_, b) => (upper ? b <= B.head || b === B.tail : b !== B.tail) ? 1 : 0);

interface Station { z: number; left: number; right: number; bones: Float32Array }

/** One side of the tear while it is being built. */
class Side {
  readonly a: number[] = [];
  readonly b: number[] = [];
  readonly t: number[] = [];
  readonly index: number[] = [];
  private readonly map = new Map<number, number>();
  constructor(private readonly count: number) {}

  point(a: number, b = a, t = 0): number {
    const key = a < b ? a * this.count + b : b * this.count + a;
    let at = this.map.get(key);
    if (at === undefined) {
      at = this.a.length;
      this.map.set(key, at);
      this.a.push(a); this.b.push(b); this.t.push(t);
    }
    return at;
  }
}

/** The four heaviest of `w`, written as skin weights that add up to 255. */
const _top = [0, 0, 0, 0];
function writeWeights(w: Float32Array, index: Uint8Array, weight: Uint8Array, o: number): void {
  let sum = 0;
  for (let k = 0; k < 4; k++) {
    let best = 0;
    for (let b = 1; b < BONES; b++) if (w[b]! > w[best]!) best = b;
    index[o + k] = w[best]! > 0 ? best : 0;
    _top[k] = w[best]!;
    sum += w[best]!;
    w[best] = 0;
  }
  let left = 255;
  for (let k = 3; k > 0; k--) {
    const v = Math.round((_top[k]! / (sum || 1)) * 255);
    weight[o + k] = v;
    left -= v;
  }
  weight[o] = left;
}

/** Flesh, bone and gut of one half, each vertex skinned by how far along the body it sits. */
class Flesh {
  readonly pos: number[] = [];
  readonly col: number[] = [];
  readonly uv: number[] = [];
  readonly index: number[] = [];
  /** Station each vertex takes its weights from, as a fraction 0..1 of the length. */
  readonly along: number[] = [];

  add(x: number, y: number, z: number, r: number, g: number, b: number): number {
    this.pos.push(x, y, z);
    this.col.push(r, g, b);
    this.uv.push(clamp(0.5 + x), clamp((z - TAIL) / (HINGE - TAIL)));
    this.along.push(clamp((z - TAIL) / (HINGE - TAIL)));
    return this.along.length - 1;
  }

  /** A closed tube along `path`, its radius and colour by step. */
  tube(path: readonly THREE.Vector3[], radius: (u: number, k: number) => number, color: (u: number, k: number) => readonly [number, number, number], sides = 7): void {
    const dir = new V(), right = new V(), up = new V();
    let prev = -1;
    const n = path.length;
    for (let i = 0; i < n; i++) {
      dir.subVectors(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
      right.set(0.13, 1, 0.07).cross(dir).normalize();
      up.crossVectors(dir, right);
      const u = i / (n - 1), first = this.along.length, p = path[i]!;
      for (let k = 0; k < sides; k++) {
        const a = k / sides * Math.PI * 2, r = radius(u, k), c = color(u, k);
        const cx = Math.cos(a) * r, cy = Math.sin(a) * r;
        this.add(p.x + right.x * cx + up.x * cy, p.y + right.y * cx + up.y * cy, p.z + right.z * cx + up.z * cy, ...c as [number, number, number]);
      }
      if (prev >= 0) for (let k = 0; k < sides; k++) {
        const l = (k + 1) % sides;
        this.index.push(prev + k, prev + l, first + k, first + k, prev + l, first + l);
      }
      prev = first;
    }
    for (const [at, flip] of [[0, true], [prev, false]] as const) {
      const start = at === 0 ? this.along.length - n * sides : at;
      for (let k = 1; k < sides - 1; k++) this.index.push(start, start + (flip ? k + 1 : k), start + (flip ? k : k + 1));
    }
  }
}

const hash = (n: number): number => { const s = Math.sin(n * 127.1 + 3.7) * 43758.5453; return s - Math.floor(s); };

/** How deep the body is hollowed out behind the tear, by station: gut, then rib cage, closing down the throat. */
function hollow(upper: boolean, z: number): number {
  const belly = Math.exp(-(((z + 0.12) / 0.2) ** 2)), chest = Math.exp(-(((z - 0.27) / 0.2) ** 2));
  const throat = 0.03 * smoothstep(0.4, 0.6, z);
  return upper ? 0.03 + 0.075 * belly + 0.12 * chest : 0.03 + 0.115 * belly + 0.17 * chest + throat;
}

function insides(upper: boolean, stations: readonly Station[]): Flesh {
  const f = new Flesh();
  const s = upper ? 1 : -1;
  const across = [-1, -0.97, -0.9, -0.82, -0.74, -0.64, -0.5, -0.32, -0.12, 0.12, 0.32, 0.5, 0.64, 0.74, 0.82, 0.9, 0.97, 1];
  const cols = across.length + 2;
  /** The bed at `u` of the width: a wall of cut muscle, then the hollow. */
  const bed = (u: number, st: Station, out: THREE.Vector3): number => {
    const mid = (st.left + st.right) / 2, half = (st.right - st.left) / 2;
    const x = mid + half * u, a = Math.abs(u);
    const into = Math.sqrt(Math.max(0, 1 - Math.min(1, a / 0.8) ** 2.6));
    const wall = a > 0.8 && a < 1 ? 0.007 * Math.sin((a - 0.8) / 0.2 * Math.PI) : 0;
    const lump = a < 0.97 ? 0.006 * Math.sin(47 * st.z + 19 * u) + 0.004 * Math.sin(113 * st.z - 31 * u) : 0;
    const d = hollow(upper, st.z) * into * clamp(half / 0.13);
    out.set(x, tearHeight(x, st.z) + s * (d - wall + lump), st.z);
    return into;
  };
  const p = new V();
  stations.forEach((st, i) => {
    const at = (u: number): void => {
      const into = bed(clamp(u, -1, 1), st, p);
      const a = Math.abs(u), n = 0.8 + 0.4 * hash(i * 31 + Math.round(u * 50));
      // The lip of skin rolled over the edge: pale outside, a fringe of fat, wet red within, near black in the hollow.
      if (a > 1) f.add(p.x + Math.sign(u) * 0.007, p.y + s * (0.004 + 0.016 * hash(i * 7 + (u > 0 ? 3 : 0))), p.z, 0.42 * n, 0.045, 0.04);
      else if (a > 0.95) f.add(p.x, p.y - s * 0.004 * n, p.z, 0.62 * n, 0.30 * n, 0.2 * n);
      else f.add(p.x, p.y, p.z, (0.5 - 0.34 * into) * n, 0.022 * (1 - 0.6 * into), 0.026 * (1 - 0.6 * into));
    };
    at(-1.2);
    across.forEach(at);
    at(1.2);
    if (i === 0) return;
    const row = i * cols, last = row - cols;
    for (let k = 0; k < cols - 1; k++) {
      const q = [last + k, last + k + 1, row + k, row + k + 1] as const;
      if (upper) f.index.push(q[0], q[1], q[2], q[2], q[1], q[3]);
      else f.index.push(q[0], q[2], q[1], q[1], q[2], q[3]);
    }
  });
  // Both ends, so nothing shows through behind the tail or in the throat.
  for (const first of [0, (stations.length - 1) * cols]) for (let k = 2; k < cols - 2; k++) {
    f.index.push(first + 1, first + k, first + k + 1, first + 1, first + k + 1, first + k);
  }

  const near = (z: number): Station => stations[Math.round(clamp((z - TAIL) / (HINGE - TAIL)) * (stations.length - 1))]!;
  const bone = (n: number): [number, number, number] => [0.62 * n, 0.52 * n, 0.38 * n];
  // Ribs: the arch of each on the wall of the hollow, snapped where the tear went through and standing proud of it.
  for (let r = 0; r < 9; r++) {
    for (const side of [-1, 1]) {
      const z = -0.02 + r * 0.058 + 0.018 * hash(r * 3 + side);
      const st = near(z);
      const path: THREE.Vector3[] = [];
      const reach = 0.026 * hash(r * 5 + side + (upper ? 0 : 40)) - 0.004;
      // Below, no two snapped at the same height; above, the cage is whole to the edge.
      const whole = upper ? 1 : 0.62 + 0.36 * hash(r * 11 + side * 5), lean = (hash(r * 13 + side) - 0.5) * 0.03;
      for (let i = 0; i <= 10; i++) {
        const u = i / 10 * whole;
        const q = new V();
        bed(side * (0.1 + 0.72 * u), st, q);
        q.y -= s * (0.007 + reach * smoothstep(0.78, 1, u));
        q.z = z + side * 0.004 + 0.03 * (1 - u) * s + lean * u * u;
        path.push(q);
      }
      path.push(path[10]!.clone().add(p.set(-side * 0.004, -s * 0.007, 0.004)));
      f.tube(path, u => (upper ? 0.0085 : 0.0068) * (u > 0.97 ? 0.35 : 1) * (1 + 0.15 * Math.sin(u * 40 + r)),
        (u, k) => u > (upper ? 0.93 : 0.6 + 0.3 * hash(r + side * 2)) ? [0.34, 0.03, 0.03] : bone(0.72 + 0.4 * hash(k + r)), 6);
    }
  }
  if (upper) {
    // The backbone, whole, in the roof of the hollow: a body and a disc for every step, a spur either side.
    const spine: THREE.Vector3[] = [];
    for (let i = 0; i <= 88; i++) {
      const z = TAIL + 0.05 + i / 88 * (HINGE - TAIL - 0.1);
      const q = new V();
      bed(0, near(z), q);
      q.y -= 0.012;
      spine.push(q);
    }
    f.tube(spine, (u, k) => {
      const beat = (u * 22) % 1;
      return (beat < 0.3 ? 0.0135 : 0.021) * (k % 4 === 0 ? 1.35 : 1) * (1 - 0.3 * smoothstep(0.75, 1, u));
    }, (u, k) => (u * 22) % 1 < 0.3 ? [0.3, 0.05, 0.05] : bone(0.65 + 0.35 * hash(k + Math.floor(u * 22))), 8);
  } else {
    const mid = (z: number) => near(z);
    // Bowel, looped back on itself along the belly.
    const gut: THREE.Vector3[] = [];
    for (let i = 0; i <= 120; i++) {
      const u = i / 120, z = -0.36 + 0.44 * u + 0.018 * Math.sin(u * 61);
      const st = mid(z), q = new V();
      const x = 0.62 * Math.sin(u * 44);
      bed(x, st, q);
      q.y += 0.024 + 0.014 * Math.sin(u * 27);
      gut.push(q);
    }
    f.tube(gut, u => 0.019 * (1 + 0.16 * Math.sin(u * 190)) * (u < 0.02 || u > 0.98 ? 0.4 : 1),
      (u, k) => { const n = 0.75 + 0.35 * hash(k * 3 + Math.floor(u * 60)); return [0.5 * n, 0.15 * n, 0.12 * n]; }, 8);
    // Two lungs and the heart between them.
    const lobe = (x: number, z0: number, z1: number, r: number, c: readonly [number, number, number]) => {
      const path: THREE.Vector3[] = [];
      for (let i = 0; i <= 14; i++) {
        const u = i / 14, z = z0 + (z1 - z0) * u, q = new V();
        bed(x, mid(z), q);
        q.y += r * 0.75;
        path.push(q);
      }
      f.tube(path, (u, k) => r * Math.sqrt(Math.max(0.03, Math.sin(Math.PI * (0.06 + 0.9 * u)))) * (1 + 0.09 * Math.sin(k * 2.1 + u * 17)),
        (u, k) => { const n = 0.75 + 0.4 * hash(k + Math.floor(u * 14) * 9); return [c[0] * n, c[1] * n, c[2] * n]; }, 10);
    };
    lobe(-0.44, 0.10, 0.46, 0.052, [0.40, 0.055, 0.06]);
    lobe(0.42, 0.13, 0.48, 0.055, [0.40, 0.055, 0.06]);
    lobe(-0.03, 0.17, 0.33, 0.042, [0.27, 0.012, 0.018]);
    // The windpipe, up the open throat to the root of the tongue.
    const pipe: THREE.Vector3[] = [];
    for (let i = 0; i <= 40; i++) {
      const z = 0.36 + i / 40 * 0.47, q = new V();
      bed(0.05 * Math.sin(i * 0.3), mid(z), q);
      q.y += 0.014;
      pipe.push(q);
    }
    f.tube(pipe, u => 0.017 * (Math.floor(u * 40) % 2 ? 1.12 : 0.92), u => Math.floor(u * 40) % 2 ? [0.55, 0.3, 0.24] : [0.4, 0.06, 0.055], 8);
  }
  return f;
}

function build(source: THREE.BufferGeometry, side: Side, flesh: Flesh, stations: readonly Station[], upper: boolean): THREE.BufferGeometry {
  const skin = side.a.length, n = skin + flesh.along.length;
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2], ['aColor', 4], ['aMat', 4]] as const) {
    const from = source.getAttribute(name) as THREE.BufferAttribute | undefined;
    if (!from) continue;
    // Quantised colours and coordinates stay quantised.
    const src = from.array, dst = new (src.constructor as new (n: number) => Float32Array)(n * size);
    for (let i = 0; i < skin; i++) {
      const a = side.a[i]! * size, b = side.b[i]! * size, t = side.t[i]!;
      for (let c = 0; c < size; c++) dst[i * size + c] = src[a + c]! + (name === 'aMat' && c === 3 ? 0 : (src[b + c]! - src[a + c]!) * t);
    }
    if (name === 'position') dst.set(flesh.pos, skin * 3);
    if (name === 'uv') {
      const scale = from.normalized ? 65535 : 1;
      for (let i = 0; i < flesh.uv.length; i++) dst[skin * 2 + i] = flesh.uv[i]! * scale;
    }
    g.setAttribute(name, new THREE.BufferAttribute(dst, size, from.normalized));
  }
  const quat = new Float32Array(n * 4), color = new Float32Array(n * 3).fill(1);
  for (let i = 0; i < n; i++) quat[i * 4 + 3] = 1;
  color.set(flesh.col, skin * 3);
  g.setAttribute('aSkinQuat', new THREE.BufferAttribute(quat, 4));
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));

  const si = source.getAttribute('skinIndex').array, sw = source.getAttribute('skinWeight').array;
  const outI = new Uint8Array(n * 4), outW = new Uint8Array(n * 4), w = new Float32Array(BONES);
  const take = (v: number, k: number) => {
    for (let j = v * 4; j < v * 4 + 4; j++) if (sw[j]) w[upper ? UPPER_BONE[si[j]!]! : si[j]!]! += sw[j]! * k;
  };
  for (let i = 0; i < skin; i++) {
    w.fill(0);
    take(side.a[i]!, 1 - side.t[i]!);
    if (side.t[i]) take(side.b[i]!, side.t[i]!);
    writeWeights(w, outI, outW, i * 4);
  }
  for (let i = 0; i < flesh.along.length; i++) {
    const at = flesh.along[i]! * (stations.length - 1), lo = Math.floor(at), hi = Math.min(stations.length - 1, lo + 1), t = at - lo;
    w.fill(0);
    for (let b = 0; b < BONES; b++) w[upper ? UPPER_BONE[b]! : b]! += stations[lo]!.bones[b]! * (1 - t) + stations[hi]!.bones[b]! * t;
    writeWeights(w, outI, outW, (skin + i) * 4);
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(outI, 4));
  g.setAttribute('skinWeight', new THREE.BufferAttribute(outW, 4, true));

  // Normals for the flesh only: the skin keeps the ones it was baked with.
  const inner = new THREE.BufferGeometry();
  inner.setAttribute('position', new THREE.Float32BufferAttribute(flesh.pos, 3));
  inner.setIndex(flesh.index);
  inner.computeVertexNormals();
  (g.getAttribute('normal').array as Float32Array).set(inner.getAttribute('normal').array, skin * 3);
  const index = new Uint32Array(side.index.length + flesh.index.length);
  index.set(side.index);
  for (let i = 0; i < flesh.index.length; i++) index[side.index.length + i] = flesh.index[i]! + skin;
  g.setIndex(new THREE.BufferAttribute(index, 1));
  g.addGroup(0, side.index.length, 0);
  g.addGroup(side.index.length, flesh.index.length, 1);
  return g;
}

/** Both halves of a hound's skin, in bind space, with what was inside it. [upper, lower]. */
export function tearHound(source: THREE.BufferGeometry): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const pos = source.getAttribute('position').array, si = source.getAttribute('skinIndex').array, sw = source.getAttribute('skinWeight').array;
  const index = source.getIndex()!.array, count = pos.length / 3;
  const d = new Float32Array(count), owner = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    let k = i * 4;
    for (let j = k + 1; j < i * 4 + 4; j++) if (sw[j]! > sw[k]!) k = j;
    const b = owner[i] = si[k]!;
    const z = pos[i * 3 + 2]!;
    const h = pos[i * 3 + 1]! - tearHeight(pos[i * 3]!, z);
    // The teeth cross and the legs reach up past the line: those go by whose they are.
    d[i] = b === B.jaw || (b >= B.upperFL && b <= B.pawBR) ? Math.min(h, -0.003)
      : b === B.tail || (b === B.head && z > HINGE) ? Math.max(h, 0.003) : h || 1e-6;
  }
  const sides = [new Side(count), new Side(count)] as const;
  const rows = 72;
  const stations: Station[] = Array.from({ length: rows }, (_, i) => ({ z: TAIL + (HINGE - TAIL) * i / (rows - 1), left: Infinity, right: -Infinity, bones: new Float32Array(BONES) }));
  const e = [0, 0, 0, 0, 0, 0];
  const edge = (o: number, a: number, b: number) => {
    const t = d[a]! / (d[a]! - d[b]!);
    e[o] = pos[a * 3]! + (pos[b * 3]! - pos[a * 3]!) * t;
    e[o + 1] = pos[a * 3 + 2]! + (pos[b * 3 + 2]! - pos[a * 3 + 2]!) * t;
    return t;
  };
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i]!, index[i + 1]!, index[i + 2]!];
    const up = v.map(p => d[p]! > 0);
    if (up[0] === up[1] && up[1] === up[2]) {
      const side = sides[up[0] ? 0 : 1];
      side.index.push(side.point(v[0]!), side.point(v[1]!), side.point(v[2]!));
      continue;
    }
    const lone = up[0] === up[1] ? 2 : up[0] === up[2] ? 1 : 0;
    const a = v[lone]!, b = v[(lone + 1) % 3]!, c = v[(lone + 2) % 3]!;
    const tb = edge(0, a, b), tc = edge(2, a, c);
    const near = sides[up[lone] ? 0 : 1], far = sides[up[lone] ? 1 : 0];
    near.index.push(near.point(a), near.point(a, b, tb), near.point(a, c, tc));
    const fb = far.point(a, b, tb), fc = far.point(a, c, tc);
    far.index.push(fb, far.point(b), far.point(c), fb, far.point(c), fc);
    // How wide the wound is here, and what moves its edge. The kit bolted on does not count.
    if (owner[a]! > B.head) continue;
    const z0 = Math.min(e[1]!, e[3]!), z1 = Math.max(e[1]!, e[3]!), pad = 0.5 / (rows - 1);
    for (const st of stations) {
      if (st.z < z0 - pad || st.z > z1 + pad) continue;
      const t = z1 - z0 < 1e-6 ? 0 : clamp((st.z - e[1]!) / (e[3]! - e[1]!));
      const x = e[0]! + (e[2]! - e[0]!) * t;
      st.left = Math.min(st.left, x);
      st.right = Math.max(st.right, x);
      for (let j = 0; j < 4; j++) for (const p of [a, b]) st.bones[si[p * 4 + j]!]! += sw[p * 4 + j]!;
    }
  }
  // A station the edge missed takes its neighbour's width.
  let good = stations.find(st => st.right - st.left > 0.02) ?? { z: 0, left: -0.1, right: 0.1, bones: new Float32Array(BONES).fill(1) };
  for (const st of stations) {
    if (st.right - st.left > 0.02) good = st;
    else { st.left = good.left; st.right = good.right; st.bones = good.bones; }
  }
  return [build(source, sides[0], insides(true, stations), stations, true), build(source, sides[1], insides(false, stations), stations, false)];
}

export interface TornHalf extends TornPiece {
  readonly skeleton: THREE.Skeleton;
}

/** Both halves of one live hound, posed as it stands, ready to be shown in its place. */
export class TornHound {
  readonly root = new THREE.Group();
  readonly upper: TornHalf;
  readonly lower: TornHalf;

  constructor(char: CharacterInstance, flesh: THREE.Material) {
    const source = char.bakePose(true, true);
    const [up, low] = tearHound(source);
    source.dispose();
    this.upper = this.half(char, up, true, flesh);
    this.lower = this.half(char, low, false, flesh);
    this.root.visible = false;
  }

  private half(char: CharacterInstance, geometry: THREE.BufferGeometry, upper: boolean, flesh: THREE.Material): TornHalf {
    const rig = RIG[upper ? 0 : 1];
    const root = new THREE.Group();
    const bones = rig.bones.map(b => { const o = new THREE.Bone(); o.name = b.name; return o; });
    rig.bones.forEach((b, i) => (b.parent < 0 ? root : bones[b.parent]!).add(bones[i]!));
    const inverses = char.mesh.skeleton.boneInverses.slice(0, BONES);
    const skeleton = makeSliceSkeleton(bones, inverses);
    // His wounds and the blood on him are kept past the bones: the two halves wear them as he did.
    const wear = (char.mesh.skeleton.boneMatrices as Float32Array).subarray(char.mesh.skeleton.bones.length * 16);
    (skeleton.boneMatrices as Float32Array).set(wear, char.mesh.skeleton.bones.length * 16);
    const mesh = new THREE.SkinnedMesh(geometry, [char.skinMaterial, flesh]);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    root.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    this.root.add(root);
    return { root, bones, geometry, rig, mask: mask(upper), skin: char.skinMaterial, skeleton,
      anchor: B.chest, wound: new V(0, 0, 0.1), facing: new V(0, upper ? -1 : 1, 0) };
  }

  /** Takes the hound's place, bone for bone. */
  copy(char: CharacterInstance): void {
    for (const h of [this.upper, this.lower]) {
      char.bones[0]!.parent!.matrixWorld.decompose(h.root.position, h.root.quaternion, h.root.scale);
      h.bones.forEach((b, i) => {
        b.position.copy(char.bones[i]!.position);
        b.quaternion.copy(char.bones[i]!.quaternion);
        b.scale.copy(char.bones[i]!.scale);
      });
    }
  }

  /** Drops what has not been handed to the gore. */
  dispose(): void {
    for (const h of [this.upper, this.lower]) {
      if (!h.root.parent) continue;
      h.geometry.dispose();
      h.skeleton.dispose();
    }
    this.root.removeFromParent();
  }
}
