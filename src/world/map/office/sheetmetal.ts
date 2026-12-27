/**
 * A steel door leaf: two pressed skins over a paper core. It dents where it is hit, deeper the harder, and a spot that has taken
 * enough is torn out in a piece, with its edges curled back the way the hit went. It never splinters and never burns.
 */
import * as THREE from 'three';
import { updatePackedNormals } from '../../../render/geometryNormals';
import { Cells, noise } from './cells';

export const SHEET = 0.056;
/** A hollow in it, metres: where, how wide, how deep, and the face (local z) it was struck on. */
export interface Dent { x: number; y: number; r: number; depth: number; side: number }
/** Hollows kept on one leaf. After that the smallest makes room. */
const DENTS = 26;
/** The most a leaf is bent out of flat. */
const BENT = 0.24;
const BARE = new THREE.Color(0.6, 0.62, 0.65), CORE = new THREE.Color(0.11, 0.085, 0.055);
const _c = new THREE.Color();

/** What a hit does to a leaf, by its damage: one round of a pistol is 22 or so, a buckshot pellet 8, a kick far more on a wide spot. */
export function dentOf(x: number, y: number, side: number, force: number, broad: boolean): Dent {
  return broad
    ? { x, y, side, r: THREE.MathUtils.clamp(0.3 + force * 0.0016, 0.3, 1.1), depth: THREE.MathUtils.clamp(0.03 + force * 0.0005, 0.03, 0.2) }
    : { x, y, side, r: THREE.MathUtils.clamp(0.075 + force * 0.0011, 0.08, 0.3), depth: THREE.MathUtils.clamp(0.008 + force * 0.00036, 0.01, 0.075) };
}

/** Adds a dent; hits close together make one deeper hollow. */
export function addDent(list: Dent[], d: Dent): void {
  for (const e of list) {
    if (e.side !== d.side || Math.hypot(e.x - d.x, e.y - d.y) > Math.min(e.r, d.r) * 0.55) continue;
    e.depth = Math.min(BENT, Math.max(e.depth, d.depth) + Math.min(e.depth, d.depth) * 0.45);
    e.r = Math.max(e.r, d.r) * 1.02;
    return;
  }
  if (list.length >= DENTS) list.splice(list.reduce((k, e, i) => (e.r * e.depth < list[k]!.r * list[k]!.depth ? i : k), 0), 1);
  list.push(d);
}

export class Sheet extends Cells {
  /** One skin, shared by its cells: points, and each cell's triangles and outline over them. */
  private readonly px: number[] = [];
  private readonly py: number[] = [];
  private readonly tris: number[][] = [];
  /** Of each cell, for each of its sides: the cell across, and the three points along it. */
  private readonly rims: { across: number; a: number; m: number; b: number }[][] = [];

  constructor(w: number, h: number, seed: number, hinges?: readonly number[]) {
    const low = h < 1.6;
    super(w, h, seed, low ? 4 * Math.max(1, Math.round(w * 1.8)) : 2 * Math.max(2, Math.round(w * 3.8)), low ? 8 : 16, hinges);
    const seen = new Map<number, number>();
    const point = (x: number, y: number): number => {
      const key = Math.round(x * 5000) * 65536 + Math.round(y * 5000);
      let i = seen.get(key);
      if (i === undefined) { seen.set(key, (i = this.px.length)); this.px.push(x); this.py.push(y); }
      return i;
    };
    const mid = (a: number, b: number) => point((this.px[a]! + this.px[b]!) / 2, (this.py[a]! + this.py[b]!) / 2);
    for (const { x, y, corners } of this.fibres) {
      const c = point(x, y), tri: number[] = [], rim: { across: number; a: number; m: number; b: number }[] = [];
      for (let j = 0; j < corners.length; j++) {
        const p = corners[(j + corners.length - 1) % corners.length]!, q = corners[j]!;
        const a = point(p.x, p.y), b = point(q.x, q.y);
        if (a === b) continue;
        const ab = mid(a, b), ca = mid(c, a), cb = mid(c, b);
        tri.push(c, ca, cb, ca, a, ab, ca, ab, cb, cb, ab, b);
        rim.push({ across: q.across, a, m: ab, b });
      }
      this.tris.push(tri);
      this.rims.push(rim);
    }
  }

  /** How far the skin on `face` is pushed out of flat at a point, along local z. */
  bend(dents: readonly Dent[], x: number, y: number, face: number): number {
    let z = 0;
    for (const d of dents) {
      const t = ((x - d.x) ** 2 + (y - d.y) ** 2) / (d.r * d.r);
      if (t >= 1) continue;
      // The struck skin goes in against the core; a broad blow takes the whole leaf with it.
      const share = face === d.side || d.r > 0.28 ? 1 : 0.4, lip = 0.12 * d.depth * Math.sin(Math.min(1, t) * Math.PI);
      z -= d.side * share * (d.depth * (1 - t) ** 2 - lip);
    }
    return THREE.MathUtils.clamp(z, -BENT, BENT);
  }

  /** `lips` says which way each missing cell was knocked out (local z), 0 when nobody saw. */
  geometry(live: Uint8Array, stain: THREE.Color, dents: readonly Dent[] = [], lips?: Int8Array): THREE.BufferGeometry {
    const n = this.px.length, T = SHEET / 2;
    const p: number[] = [], c: number[] = [], uv: number[] = [], idx: number[] = [];
    const put = (x: number, y: number, z: number, col: THREE.Color, light = 1): number => {
      p.push(x, y, z); c.push(col.r * light, col.g * light, col.b * light); uv.push(x / this.w, y / this.h);
      return p.length / 3 - 1;
    };
    const depth = [new Float32Array(n), new Float32Array(n)];
    for (const [k, face] of [1, -1].entries()) for (let i = 0; i < n; i++) {
      const x = this.px[i]!, y = this.py[i]!;
      let z = this.bend(dents, x, y, face) + face * T, worn = 0;
      for (const d of dents) if (d.side === face && d.r < 0.3) worn = Math.max(worn, 1 - Math.hypot(x - d.x, y - d.y) / (d.r * 0.5));
      // The two skins never pass through each other.
      depth[k]![i] = z;
      if (k) { const over = depth[0]![i]! - z - 0.006; if (over < 0) { z += over; depth[1]![i] = z; } }
      put(x, y, z, worn > 0 ? _c.copy(stain).lerp(BARE, Math.min(0.75, worn)) : stain);
    }
    for (let i = 0; i < live.length; i++) {
      if (!live[i]) continue;
      const t = this.tris[i]!;
      for (let j = 0; j < t.length; j += 3) idx.push(t[j]!, t[j + 1]!, t[j + 2]!, n + t[j]!, n + t[j + 2]!, n + t[j + 1]!);
      for (const { across, a, m, b } of this.rims[i]!) {
        if (across >= 0 && live[across]) continue;
        const torn = across >= 0, col = torn ? CORE : stain, light = torn ? 1 : 0.72;
        for (const [u, v] of [[a, m], [m, b]] as const) {
          const k = put(this.px[u]!, this.py[u]!, depth[0]![u]!, col, light);
          put(this.px[u]!, this.py[u]!, depth[1]![u]!, col, light);
          put(this.px[v]!, this.py[v]!, depth[1]![v]!, col, light);
          put(this.px[v]!, this.py[v]!, depth[0]![v]!, col, light);
          idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
        }
        if (!torn) continue;
        // Torn plate curls away from the hole's middle: long on the side the hit left by, a short burr where it came in.
        const hole = this.fibres[across]!, seed = across * 157 + i * 11, way = lips?.[across] || (noise(seed) < 0.5 ? -1 : 1);
        for (const [k, face] of [1, -1].entries()) {
          const out = face === way, reach = out ? 0.3 + 0.55 * noise(seed + 3) : 0.12 + 0.2 * noise(seed + 5), curl = way * (out ? 0.03 + 0.075 * noise(seed + 7) : 0.012);
          const ax = this.px[a]!, ay = this.py[a]!, bx = this.px[b]!, by = this.py[b]!, za = depth[k]![a]!, zb = depth[k]![b]!;
          const s = 0.3 + 0.4 * noise(seed + 9), ex = ax + (bx - ax) * s, ey = ay + (by - ay) * s, ez = (za + zb) / 2;
          const at = (f: number, lift: number, side: number): [number, number, number] =>
            [ex + (hole.x - ex) * reach * f + (side * (bx - ax)) * (1 - f) * 0.42, ey + (hole.y - ey) * reach * f + (side * (by - ay)) * (1 - f) * 0.42, ez + curl * lift];
          const k0 = put(ax, ay, za, stain, 0.85); put(bx, by, zb, stain, 0.85);
          const k2 = put(...at(0.5, 0.45, -1), BARE, 0.8); put(...at(0.5, 0.45, 1), BARE, 0.95);
          const k4 = put(...at(1, 1.3, 0), BARE, 1.25);
          idx.push(k0, k0 + 1, k2 + 1, k0, k2 + 1, k2, k2, k2 + 1, k4);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    updatePackedNormals(g);
    return g;
  }

  /** The same leaf as plain prisms, for the physics. */
  solid(live: Uint8Array): { points: Float32Array; faces: Uint32Array } {
    const points: number[] = [], faces: number[] = [], z = SHEET / 2;
    live.forEach((on, i) => {
      if (!on) return;
      const { corners } = this.fibres[i]!, base = points.length / 3, n = corners.length;
      for (const q of corners) points.push(q.x, q.y, z, q.x, q.y, -z);
      for (let j = 0; j < n; j++) {
        const a = base + j * 2, b = base + ((j + 1) % n) * 2;
        if (j > 1) faces.push(base, a - 2, a, base + 1, a + 1, a - 1);
        const { across } = corners[(j + 1) % n]!;
        if (across < 0 || !live[across]) faces.push(a, a + 1, b + 1, a, b + 1, b);
      }
    });
    return { points: new Float32Array(points), faces: new Uint32Array(faces) };
  }
}

/** Enamel over pressed steel: a rolled grain, scuffs low down where boots and trolleys go, an eased edge. Grey, so the paint is a tint. */
export function enamel(): THREE.DataTexture {
  const w = 128, h = 256, data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = i / w, v = j / h, k = (j * w + i) * 4, edge = Math.min(u * w, (w - 1 - i), j, h - 1 - j);
    let t = 0.93 + 0.05 * noise(i * 7 + j * 131) + 0.03 * Math.sin(v * 9 + Math.sin(u * 7));
    // Long scratches at hand and boot height, and dirt towards the floor.
    for (let s = 0; s < 9; s++) {
      const y0 = s < 6 ? 0.02 + 0.13 * noise(s * 3 + 5) : 0.36 + 0.14 * noise(s * 5 + 1), slope = (noise(s + 40) - 0.5) * 0.16;
      if (Math.abs(v - y0 - slope * (u - 0.5)) < 0.0022 && u > noise(s + 70) * 0.5 && u < 0.5 + noise(s + 90) * 0.5) t += s % 2 ? 0.16 : -0.24;
    }
    t *= 1 - 0.2 * Math.max(0, 0.09 - v) / 0.09;
    if (edge < 2) t *= 0.72;
    const b = Math.max(0, Math.min(255, 238 * t));
    data[k] = data[k + 1] = data[k + 2] = b;
    data[k + 3] = 255;
  }
  const map = new THREE.DataTexture(data, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** The mark of one round on steel: a dark pit, a bright ring of bare metal round it, flakes of paint gone beyond. Colour and shape. */
export function pock(): { map: THREE.DataTexture; normal: THREE.DataTexture } {
  const n = 64, col = new Uint8Array(n * n * 4), nor = new Uint8Array(n * n * 4);
  const high = (r: number) => (r < 0.5 ? -((1 - (r / 0.5) ** 2) ** 2) : r < 0.72 ? 0.16 * Math.sin(((r - 0.5) / 0.22) * Math.PI) : 0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5) / n * 2 - 1, y = (j + 0.5) / n * 2 - 1, a = Math.atan2(y, x), k = (j * n + i) * 4;
    const rag = 1 + 0.13 * Math.sin(a * 5 + 1) + 0.09 * Math.sin(a * 9 + 2) + 0.05 * Math.sin(a * 17), r = Math.hypot(x, y) / rag;
    const t = r < 0.14 ? 0.12 : r < 0.5 ? 0.42 + 0.5 * (r - 0.14) : 0.82;
    col[k] = 255 * t; col[k + 1] = 255 * t * 1.01; col[k + 2] = 255 * t * 1.03;
    col[k + 3] = 255 * THREE.MathUtils.clamp((0.72 - r) / 0.07, 0, 1);
    const e = 0.02, len = Math.hypot(x, y) || 1, slope = (high(r + e) - high(r - e)) / (2 * e) * 0.55, m = Math.hypot(slope, 1);
    nor[k] = 127.5 - 127.5 * (slope * x / len) / m; nor[k + 1] = 127.5 - 127.5 * (slope * y / len) / m; nor[k + 2] = 127.5 + 127.5 / m; nor[k + 3] = 255;
  }
  const make = (d: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataTexture(d, n, n);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.generateMipmaps = true;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.needsUpdate = true;
    return t;
  };
  return { map: make(col, true), normal: make(nor, false) };
}
