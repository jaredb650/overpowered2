/**
 * A small hard-surface mesher for the two swordsmen's armour (docs/notes/duelists.md): curved plates with real thickness and
 * a chamfered rim, bevelled outlines, lathes, tubes and cords, all in one vertex-coloured mesh a piece.
 *
 * Everything is written in the body's bind pose at human scale (metres, x to his left, y up, z ahead), as the baker's models
 * are, so a plate can be placed by the bone it covers and read off a drawing. Every triangle carries its paint: colour,
 * roughness, metal, and how much a worn edge shows through (`plateFinish.ts` reads that from uv.x).
 */
import * as THREE from 'three';
import { mergeVertices, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export type V3 = readonly [number, number, number];
export type V2 = readonly [number, number];

export interface Tone {
  /** sRGB. */
  c: number;
  rough: number;
  metal: number;
  /** 0..1 how worn a rim of it is. */
  wear?: number;
}

export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const mix = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
export const smooth = (t: number): number => { const k = clamp01(t); return k * k * (3 - 2 * k); };

/** Straight lines through (key, value) pairs, for the profile of a plate along its height. */
export function track(keys: readonly V2[], t: number): number {
  if (t <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [a, x] = keys[i - 1]!, [b, y] = keys[i]!;
    if (t <= b) return lerp(x, y, smooth((t - a) / (b - a || 1)));
  }
  return keys[keys.length - 1]![1];
}

/** A curve through its points (Catmull-Rom), `n` steps a span. */
export function curve(pts: readonly V3[], n = 6): V3[] {
  const c = new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'centripetal');
  return c.getPoints((pts.length - 1) * n).map(p => [p.x, p.y, p.z]);
}

/** A place and a way round to build in. */
export interface Frame { o: V3; x: V3; y: V3; z: V3 }
export const frame = (o: V3, z: V3, up: V3 = [0, 1, 0]): Frame => {
  const f = norm(z);
  let x = cross(up, f);
  if (Math.hypot(...x) < 1e-4) x = cross([0, 0, 1], f);
  x = norm(x);
  return { o, x, y: cross(f, x), z: f };
};
export const place = (f: Frame, p: V3): V3 => [
  f.o[0] + f.x[0] * p[0] + f.y[0] * p[1] + f.z[0] * p[2],
  f.o[1] + f.x[1] * p[0] + f.y[1] * p[1] + f.z[1] * p[2],
  f.o[2] + f.x[2] * p[0] + f.y[2] * p[1] + f.z[2] * p[2],
];

export interface SheetOptions {
  /** Metres of plate, laid inward from the outer face. */
  thick?: number;
  /** Chamfer along the rim, metres down from the outer face, and how far in it starts as a share of the plate. */
  drop?: number;
  inset?: number;
  edge?: Tone;
  inner?: Tone;
  /** Paint by place on the plate, over `tone`. */
  tone?: (u: number, v: number) => Tone;
}

const color = new THREE.Color();
const UP: V3 = [0, 1, 0];

export class Piece {
  private readonly pos: number[] = [];
  private readonly col: number[] = [];
  private readonly srf: number[] = [];
  private readonly uv: number[] = [];
  private readonly lit: number[] = [];

  get triangles(): number { return this.pos.length / 9; }

  tri(a: V3, b: V3, c: V3, t: Tone, worn = 0): void {
    this.pos.push(...a, ...b, ...c);
    color.setHex(t.c, THREE.SRGBColorSpace);
    for (let i = 0; i < 3; i++) {
      this.col.push(color.r, color.g, color.b);
      this.srf.push(t.rough, t.metal);
      this.uv.push(worn * (t.wear ?? 0), 0);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, t: Tone, worn = 0): void {
    this.tri(a, b, c, t, worn);
    this.tri(a, c, d, t, worn);
  }

  /** An unlit triangle: eyes, a hot edge. */
  glowQuad(a: V3, b: V3, c: V3, d: V3): void {
    this.lit.push(...a, ...b, ...c, ...a, ...c, ...d);
  }

  /**
   * A curved plate. `f(u, v)` is its outer face, u across and v down, both 0..1; the plate hangs `thick` inside it with its
   * rim cut at an angle. `out` is any point on the outer side, which settles which way it faces.
   */
  sheet(f: (u: number, v: number) => V3, nu: number, nv: number, tone: Tone, out: V3, o: SheetOptions = {}): this {
    const thick = o.thick ?? 0.006, drop = o.drop ?? thick * 0.55, inset = o.inset ?? 0.04;
    const edge = o.edge ?? tone, inner = o.inner ?? tone;
    const us = steps(nu, inset), vs = steps(nv, inset);
    const e = 1e-3;
    const outer: V3[][] = [], under: V3[][] = [];
    const facing = (u: number, v: number): V3 => {
      const du = sub(f(Math.min(1, u + e), v), f(Math.max(0, u - e), v));
      const dv = sub(f(u, Math.min(1, v + e)), f(u, Math.max(0, v - e)));
      return norm(cross(du, dv));
    };
    // Which side is out is settled once, at the middle: a plate that wraps a limb has its ends facing the other way.
    const way = dot(facing(0.5, 0.5), sub(out, f(0.5, 0.5))) < 0 ? -1 : 1;
    for (let j = 0; j < vs.length; j++) {
      const row: V3[] = [], low: V3[] = [];
      for (let i = 0; i < us.length; i++) {
        const u = us[i]!, v = vs[j]!;
        const p = f(u, v);
        const n = mul(facing(u, v), way);
        const rim = i === 0 || j === 0 || i === us.length - 1 || j === vs.length - 1;
        row.push(rim ? add(p, mul(n, -drop)) : p);
        low.push(add(p, mul(n, -thick)));
      }
      outer.push(row);
      under.push(low);
    }
    // u across then v down is the outer side's own order when the two agree.
    const flip = way < 0;
    const put = (p: V3, q: V3, r: V3, s: V3, t: Tone, w: number) => (flip ? this.quad(p, s, r, q, t, w) : this.quad(p, q, r, s, t, w));
    const nI = us.length - 1, nJ = vs.length - 1;
    for (let j = 0; j < nJ; j++) for (let i = 0; i < nI; i++) {
      const rim = i === 0 || j === 0 || i === nI - 1 || j === nJ - 1;
      const t = rim ? edge : o.tone ? o.tone((us[i]! + us[i + 1]!) / 2, (vs[j]! + vs[j + 1]!) / 2) : tone;
      put(outer[j]![i]!, outer[j]![i + 1]!, outer[j + 1]![i + 1]!, outer[j + 1]![i]!, t, rim ? 1 : 0);
      put(under[j]![i]!, under[j + 1]![i]!, under[j + 1]![i + 1]!, under[j]![i + 1]!, inner, 0);
    }
    for (let i = 0; i < nI; i++) {
      put(outer[0]![i + 1]!, outer[0]![i]!, under[0]![i]!, under[0]![i + 1]!, edge, 1);
      put(outer[nJ]![i]!, outer[nJ]![i + 1]!, under[nJ]![i + 1]!, under[nJ]![i]!, edge, 1);
    }
    for (let j = 0; j < nJ; j++) {
      put(outer[j]![0]!, outer[j + 1]![0]!, under[j + 1]![0]!, under[j]![0]!, edge, 1);
      put(outer[j + 1]![nI]!, outer[j]![nI]!, under[j]![nI]!, under[j + 1]![nI]!, edge, 1);
    }
    return this;
  }

  /** A bevelled 2D outline (counter-clockwise), `depth` thick about z = 0 of `f`. */
  prism(pts: readonly V2[], depth: number, bevel: number, f: Frame, tone: Tone, edge: Tone = tone): this {
    const area = pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]!; return s + p[0] * q[1] - q[0] * p[1]; }, 0);
    const ring = area < 0 ? [...pts].reverse() : [...pts];
    const n = ring.length;
    const inset = ring.map((p, i): V2 => {
      const a = ring[(i + n - 1) % n]!, b = ring[(i + 1) % n]!;
      const d1 = unit2([p[0] - a[0], p[1] - a[1]]), d2 = unit2([b[0] - p[0], b[1] - p[1]]);
      const m = unit2([-(d1[1] + d2[1]), d1[0] + d2[0]]);
      const k = Math.min(2.2, 1 / Math.max(0.3, -d1[1] * m[0] + d1[0] * m[1]));
      return [p[0] + m[0] * bevel * k, p[1] + m[1] * bevel * k];
    });
    const h = depth / 2;
    const faces = THREE.ShapeUtils.triangulateShape(inset.map(p => new THREE.Vector2(p[0], p[1])), []);
    const at = (p: V2, z: number) => place(f, [p[0], p[1], z]);
    for (const [a, b, c] of faces as [number, number, number][]) {
      this.tri(at(inset[a]!, h), at(inset[b]!, h), at(inset[c]!, h), tone);
      this.tri(at(inset[c]!, -h), at(inset[b]!, -h), at(inset[a]!, -h), tone);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.quad(at(ring[i]!, h - bevel), at(ring[j]!, h - bevel), at(inset[j]!, h), at(inset[i]!, h), edge, 1);
      this.quad(at(ring[i]!, -h + bevel), at(ring[j]!, -h + bevel), at(ring[j]!, h - bevel), at(ring[i]!, h - bevel), edge, 0.5);
      this.quad(at(inset[i]!, -h), at(inset[j]!, -h), at(ring[j]!, -h + bevel), at(ring[i]!, -h + bevel), edge, 1);
    }
    return this;
  }

  /** Rings of the same number of points, skinned one to the next. `closed`: each ring meets its own start. */
  loft(rings: readonly (readonly V3[])[], tone: Tone | ((ring: number, i: number) => Tone), o: { closed?: boolean; caps?: boolean; out?: V3; worn?: (ring: number) => number } = {}): this {
    const closed = o.closed ?? true;
    const m = rings[0]!.length;
    const at = (k: number, i: number) => (typeof tone === 'function' ? tone(k, i) : tone);
    const first = rings[0]!, second = rings[1]!;
    const centre = mul(first.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / m);
    const away = o.out ? sub(o.out, first[0]!) : sub(first[0]!, centre);
    const flip = dot(cross(sub(first[1]!, first[0]!), sub(second[0]!, first[0]!)), away) < 0;
    for (let k = 0; k + 1 < rings.length; k++) {
      for (let i = 0; i < (closed ? m : m - 1); i++) {
        const j = (i + 1) % m;
        const a = rings[k]![i]!, b = rings[k]![j]!, c = rings[k + 1]![j]!, d = rings[k + 1]![i]!;
        const w = o.worn?.(k) ?? 0;
        if (flip) this.quad(a, d, c, b, at(k, i), w);
        else this.quad(a, b, c, d, at(k, i), w);
      }
    }
    if (o.caps) {
      for (const [ring, sign, k] of [[first, -1, 0], [rings[rings.length - 1]!, 1, rings.length - 1]] as const) {
        const c = mul(ring.reduce<V3>((s, p) => add(s, p), [0, 0, 0]), 1 / m);
        for (let i = 0; i < m; i++) {
          const j = (i + 1) % m;
          if ((sign > 0) === !flip) this.tri(ring[i]!, ring[j]!, c, at(k, i));
          else this.tri(ring[j]!, ring[i]!, c, at(k, i));
        }
      }
    }
    return this;
  }

  /** A round (or `flat`) bar along a path. */
  tube(path: readonly V3[], r: number | ((t: number) => number), tone: Tone, sides = 6, flat = 1, up: V3 = UP): this {
    const n = path.length;
    let side: V3 | null = null;
    const rings: V3[][] = path.map((p, i) => {
      const dir = norm(sub(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!));
      let x: V3 = side ?? cross(up, dir);
      x = sub(x, mul(dir, dot(x, dir)));
      if (Math.hypot(...x) < 1e-3) x = cross([1, 0, 0], dir);
      x = norm(x);
      side = x;
      const y = cross(dir, x);
      const rr = typeof r === 'number' ? r : r(i / (n - 1));
      return Array.from({ length: sides }, (_, k): V3 => {
        const a = ((k + 0.5) / sides) * Math.PI * 2;
        return add(p, add(mul(x, Math.cos(a) * rr), mul(y, Math.sin(a) * rr * flat)));
      });
    });
    return this.loft(rings, tone, { caps: true });
  }

  /** A box with its edges cut, `h` the half size, on `f`. */
  box(f: Frame, h: V3, ch: number, tone: Tone, edge: Tone = tone): this {
    const [x, y] = [h[0], h[1]];
    const c = Math.min(ch, x * 0.95, y * 0.95);
    return this.prism([[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]], h[2] * 2, Math.min(ch, h[2] * 0.9), f, tone, edge);
  }

  /** A thin line of light set along a surface: `path` lies on it, `n` is the way it faces at each point. */
  line(path: readonly V3[], n: (i: number) => V3, half: number, lift = 0.0012): this {
    const m = path.length;
    const edge = path.map((p, i): [V3, V3] => {
      const dir = sub(path[Math.min(m - 1, i + 1)]!, path[Math.max(0, i - 1)]!);
      const up = norm(n(i)), side = mul(norm(cross(up, dir)), half);
      const o = add(p, mul(up, lift));
      return [add(o, side), sub(o, side)];
    });
    for (let i = 0; i + 1 < m; i++) {
      const [a, b] = edge[i]!, [c, d] = edge[i + 1]!;
      this.glowQuad(a, b, d, c);
      this.glowQuad(c, d, b, a);
    }
    return this;
  }

  /** A hexagonal bolt head. */
  bolt(c: V3, n: V3, r: number, tone: Tone, high = 0.45): this {
    const f = frame(c, n, Math.abs(norm(n)[1]) > 0.9 ? [0, 0, 1] : UP);
    return this.lathe(f, [[r, -r * 0.2], [r, r * high * 0.7], [r * 0.82, r * high], [r * 0.4, r * high], [r * 0.34, r * high * 0.5]], 6, tone);
  }

  /** A grille: a rim, the dark behind it, and slats laid across. */
  vent(f: Frame, w: number, h: number, slats: number, rim: Tone, dark: Tone, slat: Tone = rim, lit = false): this {
    this.box({ ...f, o: place(f, [0, 0, 0.0005]) }, [w + 0.006, h + 0.006, 0.003], 0.003, rim);
    this.box({ ...f, o: place(f, [0, 0, 0.0025]) }, [w, h, 0.0018], 0.0008, dark);
    for (let i = 0; i < slats; i++) {
      const y = lerp(-h, h, (i + 0.5) / slats);
      if (lit) this.line([place(f, [-w * 0.9, y - h / slats * 0.5, 0.0046]), place(f, [w * 0.9, y - h / slats * 0.5, 0.0046])], () => f.z, 0.0011, 0);
      this.box({ ...f, o: place(f, [0, y, 0.0052]) }, [w * 0.98, Math.min(h / slats * 0.42, 0.005), 0.0022], 0.0012, slat);
    }
    return this;
  }

  /** A ram: a thick sleeve, a bright rod, a collar at each end. */
  piston(a: V3, b: V3, r: number, sleeve: Tone, rod: Tone, share = 0.56): this {
    const m = mix(a, b, share), d = norm(sub(b, a));
    this.tube([a, m], r, sleeve, 8);
    this.tube([m, b], r * 0.56, rod, 7);
    this.tube([sub(m, mul(d, r * 0.9)), add(m, mul(d, r * 0.3))], r * 1.24, sleeve, 8);
    for (const e of [a, b]) this.tube([sub(e, mul(d, r * 0.5)), add(e, mul(d, r * 0.5))], r * 1.2, sleeve, 8);
    return this;
  }

  /** Ribbed hose. */
  hose(path: readonly V3[], r: number, tone: Tone, ribs: number): this {
    const c = curve(path, Math.max(4, Math.ceil((ribs * 2) / (path.length - 1))));
    return this.tube(c, t => r * (1 + 0.16 * Math.sign(Math.sin(t * ribs * Math.PI * 2))), tone, 7);
  }

  /** A short raised cord or bar with no back, for lacing: ten triangles. */
  cord(a: V3, b: V3, across: V3, n: V3, half: number, high: number, tone: Tone): this {
    const s = mul(norm(across), half), up = mul(norm(n), high), in_ = mul(norm(sub(b, a)), half * 0.8);
    const lo = [sub(a, s), add(a, s), add(b, s), sub(b, s)] as const;
    const hi = [add(add(sub(a, mul(s, 0.62)), up), in_), add(add(add(a, mul(s, 0.62)), up), in_), sub(add(add(b, mul(s, 0.62)), up), in_), sub(add(sub(b, mul(s, 0.62)), up), in_)] as const;
    const flip = dot(cross(sub(hi[1], hi[0]), sub(hi[3], hi[0])), n) < 0;
    const q = (p: V3, r: V3, t: V3, u: V3) => (flip ? this.quad(p, u, t, r, tone) : this.quad(p, r, t, u, tone));
    q(hi[0], hi[1], hi[2], hi[3]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      q(lo[i]!, lo[j]!, hi[j]!, hi[i]!);
    }
    return this;
  }

  /** A domed stud. */
  stud(c: V3, n: V3, r: number, tone: Tone, sides = 7): this {
    const f = frame(c, n, Math.abs(n[1]) > 0.9 ? [0, 0, 1] : UP);
    const ring = (k: number, z: number) => Array.from({ length: sides }, (_, i): V3 => {
      const a = (i / sides) * Math.PI * 2;
      return place(f, [Math.cos(a) * r * k, Math.sin(a) * r * k, z * r]);
    });
    const base = ring(1, 0), mid = ring(0.72, 0.48), tip = place(f, [0, 0, r * 0.68]);
    for (let i = 0; i < sides; i++) {
      const j = (i + 1) % sides;
      this.quad(base[i]!, base[j]!, mid[j]!, mid[i]!, tone, 0.6);
      this.tri(mid[i]!, mid[j]!, tip, tone, 0.6);
    }
    return this;
  }

  /** A turned solid about `f.z`: (radius, height) stations. */
  lathe(f: Frame, stations: readonly V2[], sides: number, tone: Tone | ((ring: number) => Tone), squash = 1): this {
    const rings = stations.map(([r, z]) => Array.from({ length: sides }, (_, i): V3 => {
      const a = (i / sides) * Math.PI * 2;
      return place(f, [Math.cos(a) * r, Math.sin(a) * r * squash, z]);
    }));
    const t = tone;
    return this.loft(rings, typeof t === 'function' ? k => t(k) : t, { caps: true });
  }

  /** The finished mesh, its flat faces flat and its curves smooth. */
  build(crease = 0.62): { solid: THREE.BufferGeometry; glow: THREE.BufferGeometry | null } {
    let g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.srf, 2));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g = toCreasedNormals(g, crease);
    const solid = mergeVertices(g, 1e-5);
    solid.computeBoundingBox();
    let glow: THREE.BufferGeometry | null = null;
    if (this.lit.length) {
      glow = new THREE.BufferGeometry();
      glow.setAttribute('position', new THREE.Float32BufferAttribute(this.lit, 3));
      glow.computeBoundingSphere();
    }
    return { solid, glow };
  }
}

function steps(n: number, inset: number): number[] {
  const out = [0, inset];
  for (let i = 1; i < n; i++) out.push(inset + (1 - 2 * inset) * (i / n));
  out.push(1 - inset, 1);
  return out;
}

const unit2 = (a: V2): V2 => {
  const l = Math.hypot(a[0], a[1]) || 1;
  return [a[0] / l, a[1] / l];
};
