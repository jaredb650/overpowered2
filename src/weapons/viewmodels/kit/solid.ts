/**
 * Faceted solids: a closed shell of flat faces, every edge between two of them cut to a narrow flat chamfer, never an arc.
 * For forms a prism cannot make (a crest that rises into a fin, a roof that fades into a block, a raked tail). Faces are given
 * as loops of points; points that fall together are welded, so a quad may close up to a triangle or to nothing. A face can
 * carry pockets: flat-floored cuts with their own chamfered rim, for a window, an inlaid plate or a thin line of light.
 */
import * as THREE from 'three';
import type { Finish, Mesher, V3 } from './mesher';
import { F } from './finishes';

export interface Pocket {
  /** The cut's outline on the face, any winding. */
  loop: readonly V3[];
  /** How deep the floor sits under the face. */
  depth: number;
  /** The floor's finish (black unless given), or a glow layer's name in its place. */
  floor?: Finish;
  glow?: string;
  /** Width of the chamfer round the rim. */
  rim?: number;
}

interface Face {
  loop: number[];
  pockets: readonly Pocket[];
  n: V3;
}

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Newell's normal of a loop: its length is twice the loop's area. */
function newell(loop: readonly V3[]): V3 {
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < loop.length; i++) {
    const a = loop[i]!;
    const b = loop[(i + 1) % loop.length]!;
    x += (a[1] - b[1]) * (a[2] + b[2]);
    y += (a[2] - b[2]) * (a[0] + b[0]);
    z += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return [x, y, z];
}

/**
 * A flat loop (counter-clockwise round `n`) with each edge moved in by its own distance: negative moves it out. Corners are
 * where the moved edges cross.
 */
function inset(loop: readonly V3[], n: V3, dist: (edge: number) => number): V3[] {
  const count = loop.length;
  const out: V3[] = [];
  for (let i = 0; i < count; i++) {
    const prev = loop[(i + count - 1) % count]!;
    const here = loop[i]!;
    const next = loop[(i + 1) % count]!;
    const m1 = cross(n, unit(sub(here, prev)));
    const m2 = cross(n, unit(sub(next, here)));
    const c1 = dist((i + count - 1) % count);
    const c2 = dist(i);
    const k = dot(m1, m2);
    const det = 1 - k * k;
    if (det < 1e-6) {
      out.push(add(here, m1, Math.abs(c1) > Math.abs(c2) ? c1 : c2));
      continue;
    }
    const a = (c1 - c2 * k) / det;
    const b = (c2 - c1 * k) / det;
    out.push(add(add(here, m1, a), m2, b));
  }
  return out;
}

export class Solid {
  private readonly points: V3[] = [];
  private readonly keys = new Map<string, number>();
  private readonly faces: Face[] = [];

  private index(p: V3): number {
    const key = `${Math.round(p[0] * 1e6)},${Math.round(p[1] * 1e6)},${Math.round(p[2] * 1e6)}`;
    let at = this.keys.get(key);
    if (at === undefined) {
      at = this.points.length;
      this.points.push(p);
      this.keys.set(key, at);
    }
    return at;
  }

  /**
   * A flat face. `out` points roughly out of the solid through it and sets the winding; without it the loop is taken as
   * counter-clockwise seen from outside. Skipped if welding leaves it fewer than three corners.
   */
  face(loop: readonly V3[], out?: V3, pockets: readonly Pocket[] = []): this {
    const ids: number[] = [];
    for (const p of loop) {
      const id = this.index(p);
      if (ids[ids.length - 1] !== id) ids.push(id);
    }
    if (ids.length > 1 && ids[0] === ids[ids.length - 1]) ids.pop();
    if (ids.length < 3) return this;
    let n = newell(ids.map(id => this.points[id]!));
    if (Math.hypot(n[0], n[1], n[2]) < 1e-12) return this;
    if (out && dot(n, out) < 0) {
      ids.reverse();
      n = [-n[0], -n[1], -n[2]];
    }
    this.faces.push({ loop: ids, pockets, n: unit(n) });
    return this;
  }

  /**
   * The faces between two rings of equal length, both counter-clockwise seen from behind (+Z), `a` the one in front. A quad
   * that is not flat is folded along the diagonal that makes a ridge; `valley` names the quads (by their first corner's place
   * in the ring) folded the other way.
   */
  band(a: readonly V3[], b: readonly V3[], valley: readonly number[] = []): this {
    const count = a.length;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const quad = [a[i]!, a[j]!, b[j]!, b[i]!];
      const ids = new Set(quad.map(p => this.index(p)));
      if (ids.size < 3) continue;
      const n = unit(cross(sub(quad[1]!, quad[0]!), sub(quad[2]!, quad[0]!)));
      const lift = ids.size < 4 ? 0 : dot(n, sub(quad[3]!, quad[0]!));
      if (Math.abs(lift) < 2e-6) {
        this.face(quad);
        continue;
      }
      // Folded along 0-2 it is a ridge when the fourth corner lies under the first triangle's plane.
      const ridge = lift < 0;
      if (ridge !== valley.includes(i)) this.face([quad[0]!, quad[1]!, quad[2]!]).face([quad[0]!, quad[2]!, quad[3]!]);
      else this.face([quad[0]!, quad[1]!, quad[3]!]).face([quad[1]!, quad[2]!, quad[3]!]);
    }
    return this;
  }

  /**
   * Emits the solid in `finish`, each edge between two faces more than a few degrees apart cut `chamfer` wide. `edge` is the chamfers'
   * own finish, and the pocket rims': a polished cut on a dull face.
   */
  build(m: Mesher, finish: Finish, chamfer: number, edge: Finish = finish): void {
    const faces = this.faces;
    const pts = this.points;
    // Each directed edge to the face it runs round and its place in that face's loop.
    const edges = new Map<number, { face: number; at: number }>();
    const key = (a: number, b: number) => a * 100003 + b;
    faces.forEach((f, face) => f.loop.forEach((a, at) => edges.set(key(a, f.loop[(at + 1) % f.loop.length]!), { face, at })));
    const twin = (f: Face, at: number) => edges.get(key(f.loop[(at + 1) % f.loop.length]!, f.loop[at]!));
    // Where each face's corners sit once its sharp edges are moved in.
    const corners = faces.map(f => {
      const loop = f.loop.map(id => pts[id]!);
      return inset(loop, f.n, at => {
        const other = twin(f, at);
        return other && dot(f.n, faces[other.face]!.n) > 0.9986 ? 0 : chamfer;
      });
    });
    m.use(finish);
    faces.forEach((f, index) => this.emitFace(m, finish, edge, f, corners[index]!));
    m.use(edge);
    // A strip along every edge, its normal halfway between its two faces'.
    faces.forEach((f, index) => {
      const count = f.loop.length;
      for (let at = 0; at < count; at++) {
        const other = twin(f, at);
        if (!other || other.face < index) continue;
        const g = faces[other.face]!;
        const mine = corners[index]!;
        const theirs = corners[other.face]!;
        const quad = [mine[(at + 1) % count]!, mine[at]!, theirs[(other.at + 1) % g.loop.length]!, theirs[other.at]!];
        const n = unit(add(f.n, g.n));
        m.tris([quad[0]!, quad[1]!, quad[2]!, quad[0]!, quad[2]!, quad[3]!], n, 1);
      }
    });
    // And a small flat where the strips meet at each corner of the solid.
    const seen = new Set<number>();
    faces.forEach((f, index) => f.loop.forEach((id, at) => {
      if (seen.has(id)) return;
      seen.add(id);
      const ring: V3[] = [];
      let n: V3 = [0, 0, 0];
      let face = index;
      let place = at;
      for (let guard = 0; guard < 32; guard++) {
        const g = faces[face]!;
        const p = corners[face]![place]!;
        const last = ring[ring.length - 1];
        if (!last || Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) > 1e-7) ring.push(p);
        n = add(n, g.n);
        const next = twin(g, place);
        if (!next) return;
        face = next.face;
        place = (next.at + 1) % faces[face]!.loop.length;
        if (face === index) break;
      }
      const first = ring[0]!;
      const last = ring[ring.length - 1]!;
      if (ring.length > 1 && Math.hypot(first[0] - last[0], first[1] - last[1], first[2] - last[2]) < 1e-7) ring.pop();
      if (ring.length < 3) return;
      n = unit(n);
      if (dot(newell(ring), n) < 0) ring.reverse();
      const out: V3[] = [];
      for (let i = 1; i + 1 < ring.length; i++) out.push(first, ring[i]!, ring[i + 1]!);
      m.tris(out, n, 1);
    }));
  }

  private emitFace(m: Mesher, finish: Finish, edge: Finish, f: Face, loop: V3[]): void {
    const n = f.n;
    const origin = loop[0]!;
    const u = unit(sub(loop[1]!, origin));
    const w = cross(n, u);
    const flat = (p: V3) => new THREE.Vector2(dot(sub(p, origin), u), dot(sub(p, origin), w));
    const holes: V3[][] = [];
    for (const pocket of f.pockets) {
      // On the face's plane, counter-clockwise round its normal.
      let cut = pocket.loop.map(p => add(p, n, -dot(sub(p, origin), n)));
      if (dot(newell(cut), n) < 0) cut = cut.reverse();
      const rim = pocket.rim ?? 0.0004;
      const mouth = inset(cut, n, () => -rim);
      const lip = cut.map(p => add(p, n, -rim));
      const floor = cut.map(p => add(p, n, -pocket.depth));
      holes.push(mouth);
      const count = cut.length;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        const inward = cross(n, unit(sub(cut[j]!, cut[i]!)));
        m.use(edge);
        m.tris([mouth[i]!, mouth[j]!, lip[j]!, mouth[i]!, lip[j]!, lip[i]!], unit(add(n, inward)), 1);
        m.use(finish);
        m.tris([lip[i]!, lip[j]!, floor[j]!, lip[i]!, floor[j]!, floor[i]!], inward);
      }
      const fill = () => {
        const tris: V3[] = [];
        for (const t of THREE.ShapeUtils.triangulateShape(floor.map(flat), [])) tris.push(...this.wound(t.map(i => floor[i]!), n));
        m.tris(tris, n);
      };
      if (pocket.glow) m.glow(pocket.glow, fill);
      else {
        m.use(pocket.floor ?? F.black);
        fill();
        m.use(finish);
      }
    }
    const all = [loop, ...holes].flat();
    const tris: V3[] = [];
    for (const t of THREE.ShapeUtils.triangulateShape(loop.map(flat), holes.map(h => h.map(flat)))) tris.push(...this.wound(t.map(i => all[i]!), n));
    m.tris(tris, n);
  }

  /** A triangle's corners in the order that faces `n`. */
  private wound(t: V3[], n: V3): V3[] {
    return dot(cross(sub(t[1]!, t[0]!), sub(t[2]!, t[0]!)), n) < 0 ? [t[0]!, t[2]!, t[1]!] : t;
  }
}

/** A side-view or section outline with each corner cut `c` back along both its edges: [x, y, own cut?], 0 leaves it sharp. */
export function cut(pts: readonly (readonly [number, number, number?])[], c: number): [number, number][] {
  const count = pts.length;
  const out: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const p = pts[i]!;
    const a = pts[(i + count - 1) % count]!;
    const b = pts[(i + 1) % count]!;
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
    const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const d = Math.min(p[2] ?? c, la * 0.45, lb * 0.45);
    if (d <= 0) {
      out.push([p[0], p[1]]);
      continue;
    }
    out.push([p[0] + ((a[0] - p[0]) / la) * d, p[1] + ((a[1] - p[1]) / la) * d]);
    out.push([p[0] + ((b[0] - p[0]) / lb) * d, p[1] + ((b[1] - p[1]) / lb) * d]);
  }
  return out;
}
