/**
 * The look of a building that comes apart. Whole, it is the map's own merged meshes with their baked shading: nothing here
 * draws. Each triangle is only told which structural member carries it, and the index buffer is put in member order. When a
 * member goes, its triangles are switched off there and handed over as loose geometry with the same vertices, tints and
 * textures, so a broken wall is still that wall.
 *
 *   claim()   at load, once a merged mesh is written and shaded: cut the long surfaces at the members' edges, sort by carrier
 *   take()    a member's triangles, relative to its centre, switched off in the static mesh
 *   shatter() the same triangles dealt out to its fracture cells along their jagged outlines, with broken edges added
 *   pool      a growing mesh per material, and another when it is full, for what is left standing or lies where it fell
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { STREET, SURFACE, THING, type GeometryArrays, type GeometryClaim, isEmissive, isFlat, type Mat } from './kit/geo';
import type { MaterialClass, StructuralNodeSpec } from './destruction';
import { fractureEdges } from './fractureSurface';
import type { FracturePiece } from './structuralFracture';

/** One load-carrying or infill part: what the solver knows about it and the static collider it already has. */
export interface StructuralMember {
  spec: StructuralNodeSpec & { pos: THREE.Vector3; half: THREE.Vector3 };
  collider: RAPIER.Collider;
  /** How far the collider stands proud of the drawn faces along its thickness. */
  proud: number;
}

/** Loose geometry of one material, in the frame of whatever carries it. */
export interface SkinPart extends GeometryArrays { mat: Mat }

/** Anything longer than this across the floor is a surface to be cut, anything shorter an object that stays in one piece. */
const WHOLE = 4.2;
/** A surface this close to a member belongs to it. */
const REACH = 0.5;
/** The same for what would else be left in the air. */
const FAR = 1.5;
const CELL = 5;
export const FLOATS = 12; // position, normal, uv, colour of a vertex being clipped

interface Run { mesh: StaticMesh; start: number; count: number; whole: boolean; x: number; y: number; z: number }
interface StaticMesh { mat: Mat; mesh: THREE.Mesh | null; idx: Uint32Array }
/** `y0` is set on a wall's end: it cuts only what lies along that wall. A floor's edge cuts all that crosses it. */
interface Line { axis: 0 | 2; at: number; from: number; to: number; y0?: number; y1?: number }

/** The thin copy of a glowing mesh that src/render/EmissiveLines.ts draws for far away. */
const linesOf = (m: StaticMesh) => m.mesh?.userData.lines as { index: THREE.BufferAttribute; start: number; base: number } | undefined;

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _n = new THREE.Vector3();
const _box = new THREE.Box3();
const ORIGIN = new THREE.Vector3();
/** Parts that lie flat, with things standing on them and hanging under them. */
const level = (kind: string) => kind === 'slab' || kind === 'roof' || kind === 'catwalk';

/** A growable vertex and index list. */
class Writer {
  private v = new Float32Array(FLOATS * 256);
  private i = new Uint32Array(768);
  nv = 0;
  ni = 0;
  reset(): void { this.nv = this.ni = 0; }
  vertex(src: ArrayLike<number>, at: number): number {
    if ((this.nv + 1) * FLOATS > this.v.length) { const v = new Float32Array(this.v.length * 2); v.set(this.v); this.v = v; }
    const o = this.nv * FLOATS;
    for (let k = 0; k < FLOATS; k++) this.v[o + k] = src[at + k]!;
    return this.nv++;
  }
  index(a: number): void {
    if (this.ni === this.i.length) { const i = new Uint32Array(this.i.length * 2); i.set(this.i); this.i = i; }
    this.i[this.ni++] = a;
  }
  /** A convex polygon as a fan. */
  fan(poly: Float32Array, n: number): void {
    if (n < 3) return;
    const base = this.nv;
    for (let k = 0; k < n; k++) this.vertex(poly, k * FLOATS);
    for (let k = 1; k < n - 1; k++) { this.index(base); this.index(base + k); this.index(base + k + 1); }
  }
  part(mat: Mat): SkinPart {
    const n = this.nv, out: SkinPart = {
      mat, p: new Float32Array(n * 3), n: new Float32Array(n * 3), uv: new Float32Array(n * 2), c: new Uint8Array(n * 4), idx: this.i.slice(0, this.ni),
    };
    for (let k = 0; k < n; k++) {
      const o = k * FLOATS, v = this.v;
      out.p.set(v.subarray(o, o + 3), k * 3);
      out.n.set(v.subarray(o + 3, o + 6), k * 3);
      out.uv[k * 2] = v[o + 6]!; out.uv[k * 2 + 1] = v[o + 7]!;
      for (let c = 0; c < 4; c++) out.c[k * 4 + c] = Math.round(v[o + 8 + c]!);
    }
    return out;
  }
}

const poly: [Float32Array, Float32Array] = [new Float32Array(FLOATS * 24), new Float32Array(FLOATS * 24)];

/** Keeps the side of `x*a + y*b + z*c <= d`. The crossing point is computed from the same end whichever triangle asks, so seams stay shut. */
export function clip(src: Float32Array, n: number, dst: Float32Array, a: number, b: number, c: number, d: number): number {
  let out = 0;
  for (let i = 0; i < n; i++) {
    const p = i * FLOATS, q = ((i + 1) % n) * FLOATS;
    const dp = src[p]! * a + src[p + 1]! * b + src[p + 2]! * c - d, dq = src[q]! * a + src[q + 1]! * b + src[q + 2]! * c - d;
    if (dp <= 0) { for (let k = 0; k < FLOATS; k++) dst[out * FLOATS + k] = src[p + k]!; out++; }
    if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) {
      const swap = src[p]! > src[q]! || (src[p] === src[q] && (src[p + 1]! > src[q + 1]! || (src[p + 1] === src[q + 1] && src[p + 2]! > src[q + 2]!)));
      const s = swap ? q : p, e = swap ? p : q, ds = swap ? dq : dp, de = swap ? dp : dq, t = ds / (ds - de);
      for (let k = 0; k < FLOATS; k++) dst[out * FLOATS + k] = src[s + k]! + (src[e + k]! - src[s + k]!) * t;
      out++;
    }
  }
  return out;
}

function load(dst: Float32Array, at: number, g: GeometryArrays, i: number): void {
  const o = at * FLOATS;
  for (let k = 0; k < 3; k++) { dst[o + k] = g.p[i * 3 + k]!; dst[o + 3 + k] = g.n[i * 3 + k]!; }
  dst[o + 6] = g.uv[i * 2]!; dst[o + 7] = g.uv[i * 2 + 1]!;
  for (let k = 0; k < 4; k++) dst[o + 8 + k] = g.c[i * 4 + k]!;
}

/** Distance from a point to a member's box, 0 inside. */
function gap(m: StructuralMember, turn: THREE.Quaternion | null, x: number, y: number, z: number): number {
  const { pos, half } = m.spec;
  _v.set(x - pos.x, y - pos.y, z - pos.z);
  if (turn) _v.applyQuaternion(_q.copy(turn).invert());
  return Math.hypot(Math.max(0, Math.abs(_v.x) - half.x), Math.max(0, Math.abs(_v.y) - half.y), Math.max(0, Math.abs(_v.z) - half.z));
}

/** A part drawn somewhere else in its frame. */
export function shifted(p: SkinPart, by: THREE.Vector3): SkinPart {
  const at = p.p.slice();
  for (let i = 0; i < at.length; i += 3) { at[i]! += by.x; at[i + 1]! += by.y; at[i + 2]! += by.z; }
  return { ...p, p: at };
}

export class StructuralSkin implements GeometryClaim {
  readonly root = new THREE.Group();
  private readonly turns: (THREE.Quaternion | null)[] = [];
  private readonly index = new Map<string, number>();
  private readonly grid = new Map<number, number[]>();
  private readonly lines: Line[] = [];
  private readonly levels: number[] = [];
  private readonly bounds = new THREE.Box3();
  private readonly runs: Run[][];
  private readonly meshes: StaticMesh[] = [];
  /** Furniture and fittings with colliders of their own, by the member they stand on or hang from. */
  private readonly fittings: { collider: RAPIER.Collider; x: number; y: number; z: number }[][];
  private readonly loose = new Map<Mat, Loose[]>();
  private readonly shut: RAPIER.Collider[] = [];

  /** `bays` are the cuts the authored walls and slabs were divided at, as well as their own ends. */
  constructor(
    readonly members: readonly StructuralMember[], private readonly material: (m: Mat) => THREE.Material,
    private readonly units: ReadonlyMap<number, number> = new Map(), private readonly owners: ReadonlyMap<number, number> = new Map(),
  ) {
    this.root.name = 'structure-loose';
    this.root.matrixAutoUpdate = false;
    this.runs = members.map(() => []);
    this.fittings = members.map(() => []);
    const lines = new Map<string, Line>(), levels = new Set<number>();
    const line = (axis: 0 | 2, at: number, from: number, to: number) => {
      const key = `${axis}:${at.toFixed(2)}`, l = lines.get(key);
      if (l) { l.from = Math.min(l.from, from); l.to = Math.max(l.to, to); } else lines.set(key, { axis, at, from, to });
    };
    members.forEach((m, i) => {
      const { pos, half, yaw, pitch, roll, kind } = m.spec;
      this.index.set(m.spec.id, i);
      const turn = yaw || pitch || roll ? new THREE.Quaternion().setFromEuler(new THREE.Euler(pitch ?? 0, yaw ?? 0, roll ?? 0, 'YXZ')) : null;
      this.turns.push(turn);
      const r = turn ? half.length() : 0;
      _box.min.set(pos.x - (r || half.x), pos.y - (r || half.y), pos.z - (r || half.z));
      _box.max.set(pos.x + (r || half.x), pos.y + (r || half.y), pos.z + (r || half.z));
      this.bounds.union(_box);
      if (!turn && level(kind)) {
        for (const s of [-1, 1]) {
          line(0, pos.x + s * half.x, pos.z - half.z - 1, pos.z + half.z + 1);
          line(2, pos.z + s * half.z, pos.x - half.x - 1, pos.x + half.x + 1);
        }
        if (kind !== 'catwalk') levels.add(Math.round((pos.y + half.y) * 100) / 100);
      } else if (turn && kind === 'catwalk') {
        // A ramp in lengths: cut across at both ends of each.
        _v.set(half.x, 0, 0).applyQuaternion(turn);
        const axis = Math.abs(_v.x) > Math.abs(_v.z) ? 0 : 2, along = axis ? _v.z : _v.x, c = axis ? pos.x : pos.z, w = half.z + 0.4;
        for (const s of [-1, 1]) this.lines.push({ axis, at: (axis ? pos.z : pos.x) + s * along, from: c - w, to: c + w, y0: pos.y - Math.abs(_v.y) - 0.6, y1: pos.y + Math.abs(_v.y) + 0.6 });
      } else if (!turn && kind === 'wall') {
        const axis = half.x > half.z ? 0 : 2, c = axis ? pos.x : pos.z, t = (axis ? half.x : half.z) + 0.4;
        for (const s of [-1, 1]) this.lines.push({ axis, at: (axis ? pos.z : pos.x) + s * (axis ? half.z : half.x), from: c - t, to: c + t, y0: pos.y - half.y, y1: pos.y + half.y });
      }
      for (let x = Math.floor((_box.min.x - FAR) / CELL); x <= Math.floor((_box.max.x + FAR) / CELL); x++) {
        for (let z = Math.floor((_box.min.z - FAR) / CELL); z <= Math.floor((_box.max.z + FAR) / CELL); z++) {
          const key = x * 4096 + z, list = this.grid.get(key);
          if (list) list.push(i); else this.grid.set(key, [i]);
        }
      }
    });
    this.lines.push(...lines.values());
    this.levels.push(...levels);
    this.bounds.expandByScalar(REACH);
  }

  // ---- load ----------------------------------------------------------------------------------------------------

  /** The member that carries a surface at this point, or -1 for the ground and everything on it. */
  private carrier(x: number, y: number, z: number): number {
    const near = this.grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!near) return -1;
    let best = -1, d = REACH, over = -1, up = Math.max(0, y) + 0.01;
    for (const i of near) {
      const m = this.members[i]!, { pos, half, kind } = m.spec, g = gap(m, this.turns[i]!, x, y, z);
      if (g < d) { d = g; best = i; }
      if (!level(kind) || this.turns[i] || Math.abs(x - pos.x) > half.x + 0.01 || Math.abs(z - pos.z) > half.z + 0.01 || (kind === 'catwalk' && Math.abs(y - pos.y) > 1.4)) continue;
      // Nearest floor under it or slab over it. The street is a floor too, and carries nothing that can fall.
      const v = Math.max(0, Math.abs(y - pos.y) - half.y);
      if (v < up) { up = v; over = i; }
    }
    if (best >= 0 || over >= 0 || y < 3) return best >= 0 ? best : over;
    // Nothing up there hangs in the air on its own: it is on the nearest wall or floor, a little farther off. A tree's crown is not on a post.
    d = FAR;
    for (const i of near) {
      const m = this.members[i]!;
      if (m.spec.kind !== 'slab' && m.spec.supportRole !== 'load_bearing') continue;
      const g = gap(m, this.turns[i]!, x, y, z);
      if (g < d) { d = g; best = i; }
    }
    return best;
  }

  /** The member an object stands on, is fixed to or hangs from. */
  private holder(min: THREE.Vector3, max: THREE.Vector3): number {
    const x = (min.x + max.x) / 2, z = (min.z + max.z) / 2;
    const near = this.grid.get(Math.floor(x / CELL) * 4096 + Math.floor(z / CELL));
    if (!near) return -1;
    let fixed = -1, d = 0.12;
    for (const i of near) {
      const { pos, half, kind } = this.members[i]!.spec;
      const flat = level(kind);
      if (this.turns[i]) continue;
      if (flat && Math.abs(min.y - pos.y - half.y) < 0.1 && Math.abs(x - pos.x) <= half.x && Math.abs(z - pos.z) <= half.z) return i;
      const dx = Math.max(0, min.x - pos.x - half.x, pos.x - half.x - max.x), dy = Math.max(0, min.y - pos.y - half.y, pos.y - half.y - max.y);
      const dz = Math.max(0, min.z - pos.z - half.z, pos.z - half.z - max.z), g = Math.hypot(dx, dy, dz) + (flat ? 0.01 : 0);
      if (g < d) { d = g; fixed = i; }
    }
    if (min.y < 0.1) {
      // Of what stands on the street only a door's frame and what is wrapped round a column go with the building: they are in its line.
      if (fixed < 0) return -1;
      const { pos, half, kind } = this.members[fixed]!.spec, dx = Math.abs(x - pos.x) - half.x < 0.02, dz = Math.abs(z - pos.z) - half.z < 0.02;
      return (kind === 'wall' && (half.x < half.z ? dx : dz)) || (kind === 'column' && dx && dz) ? fixed : -1;
    }
    return fixed >= 0 ? fixed : this.carrier(x, (min.y + max.y) / 2, z);
  }

  /** Handles of every fitting's collider: things that go with their floor, so nothing should rest on them for good. */
  readonly fitted = new Set<number>();

  /** Files a fitting's collider under what holds it. Call once per collider that is not itself a member. */
  fit(collider: RAPIER.Collider, half: THREE.Vector3, unit = 0): void {
    if (unit === STREET) return;
    const t = collider.translation();
    _box.min.set(t.x - half.x, t.y - half.y, t.z - half.z);
    _box.max.set(t.x + half.x, t.y + half.y, t.z + half.z);
    const i = this.units.get(unit) ?? (this.bounds.intersectsBox(_box) ? this.holder(_box.min, _box.max) : -1);
    if (i < 0) return;
    this.fittings[i]!.push({ collider, x: t.x, y: _box.min.y, z: t.z });
    this.fitted.add(collider.handle);
  }

  claim(mat: Mat, g: GeometryArrays, marks: readonly number[]): (GeometryArrays & { bind(mesh: THREE.Mesh): void }) | null {
    const verts: number[] = []; // cut vertices, appended after the originals
    const first = g.p.length / 3;
    let added = 0;
    const tris: number[] = [], owner: number[] = [], object: number[] = [];
    const wholes = new Map<number, [number, number, number]>();
    const emit = (a: number, b: number, c: number, who: number, id: number) => { tris.push(a, b, c); owner.push(who); object.push(id); };
    const B = this.bounds, end = g.idx.length;
    const lo = new THREE.Vector3(), hi = new THREE.Vector3();
    for (let m = 0; m < marks.length; m += 2) {
      const i0 = marks[m]!, i1 = marks[m + 2] ?? end, id = m >> 1, unit = this.owners.get(marks[m + 1]!), fixed = unit ? this.units.get(unit) : undefined;
      lo.setScalar(Infinity); hi.setScalar(-Infinity);
      for (let i = i0; i < i1; i++) {
        const v = g.idx[i]! * 3;
        for (let k = 0; k < 3; k++) { const x = g.p[v + k]!; if (x < lo.getComponent(k)) lo.setComponent(k, x); if (x > hi.getComponent(k)) hi.setComponent(k, x); }
      }
      if (unit === STREET || (fixed === undefined && (hi.x < B.min.x || lo.x > B.max.x || hi.z < B.min.z || lo.z > B.max.z || lo.y > B.max.y || hi.y < 0.03))) {
        for (let i = i0; i < i1; i += 3) emit(g.idx[i]!, g.idx[i + 1]!, g.idx[i + 2]!, -1, id);
        continue;
      }
      if (unit === THING || fixed !== undefined || (unit !== SURFACE && hi.x - lo.x <= WHOLE && hi.z - lo.z <= WHOLE && hi.y - lo.y <= 3.6)) {
        const who = fixed ?? this.holder(lo, hi);
        if (who >= 0) wholes.set(id, [(lo.x + hi.x) / 2, lo.y, (lo.z + hi.z) / 2]);
        for (let i = i0; i < i1; i += 3) emit(g.idx[i]!, g.idx[i + 1]!, g.idx[i + 2]!, who, id);
        continue;
      }
      for (let i = i0; i < i1; i += 3) {
        const a = g.idx[i]!, b = g.idx[i + 1]!, c = g.idx[i + 2]!;
        this.cut(g, a, b, c, (src, n, whole) => {
          let x = 0, y = 0, z = 0;
          for (let k = 0; k < n; k++) { x += src[k * FLOATS]!; y += src[k * FLOATS + 1]!; z += src[k * FLOATS + 2]!; }
          const who = this.carrier(x / n, y / n, z / n);
          if (whole) { emit(a, b, c, who, id); return; }
          const base = first + added;
          for (let k = 0; k < n * FLOATS; k++) verts.push(src[k]!);
          added += n;
          for (let k = 1; k < n - 1; k++) emit(base, base + k, base + k + 1, who, id);
        });
      }
    }
    // Counting sort by carrier, keeping each object's triangles together: the static rest first.
    const count = owner.length, starts = new Uint32Array(this.members.length + 2);
    for (let t = 0; t < count; t++) starts[owner[t]! + 2]!++;
    for (let i = 1; i < starts.length; i++) starts[i]! += starts[i - 1]!;
    const idx = new Uint32Array(count * 3), held: StaticMesh = { mat, mesh: null, idx };
    for (let t = 0; t < count; t++) {
      const who = owner[t]!, at = starts[who + 1]!++;
      idx[at * 3] = tris[t * 3]!; idx[at * 3 + 1] = tris[t * 3 + 1]!; idx[at * 3 + 2] = tris[t * 3 + 2]!;
      if (who < 0) continue;
      const w = wholes.get(object[t]!), runs = this.runs[who]!, last = runs[runs.length - 1];
      if (last && last.mesh === held && last.start + last.count === at * 3 && last.whole === !!w && (!w || (last.x === w[0] && last.z === w[2]))) last.count += 3;
      else runs.push({ mesh: held, start: at * 3, count: 3, whole: !!w, x: w?.[0] ?? 0, y: w?.[1] ?? 0, z: w?.[2] ?? 0 });
    }
    const total = first + added, out: GeometryArrays = {
      p: new Float32Array(total * 3), n: new Float32Array(total * 3), uv: new Float32Array(total * 2), c: new Uint8Array(total * 4), idx,
    };
    out.p.set(g.p); out.n.set(g.n); out.uv.set(g.uv); out.c.set(g.c);
    for (let k = 0; k < added; k++) {
      const o = k * FLOATS, v = first + k;
      for (let j = 0; j < 3; j++) { out.p[v * 3 + j] = verts[o + j]!; out.n[v * 3 + j] = verts[o + 3 + j]!; }
      out.uv[v * 2] = verts[o + 6]!; out.uv[v * 2 + 1] = verts[o + 7]!;
      for (let j = 0; j < 4; j++) out.c[v * 4 + j] = Math.round(verts[o + 8 + j]!);
    }
    this.meshes.push(held);
    return { ...out, bind: mesh => {
      held.mesh = mesh;
      // A big mesh draws from this very array: what is switched off in it has to be on record elsewhere.
      if (mesh.geometry.index!.array === idx) held.idx = idx.slice();
    } };
  }

  /** Divides one triangle at the bays' lines and the storeys. */
  private cut(g: GeometryArrays, a: number, b: number, c: number, out: (src: Float32Array, n: number, whole: boolean) => void): void {
    const first = new Float32Array(FLOATS * 3);
    load(first, 0, g, a); load(first, 1, g, b); load(first, 2, g, c);
    let pieces: { v: Float32Array; n: number }[] = [{ v: first, n: 3 }];
    const range = (k: number) => [Math.min(first[k]!, first[FLOATS + k]!, first[2 * FLOATS + k]!), Math.max(first[k]!, first[FLOATS + k]!, first[2 * FLOATS + k]!)] as const;
    const x = range(0), y = range(1), z = range(2);
    const split = (nx: number, ny: number, nz: number, d: number) => {
      const next: typeof pieces = [];
      for (const p of pieces) for (const s of [1, -1]) {
        const v = new Float32Array(FLOATS * (p.n + 1)), n = clip(p.v, p.n, v, nx * s, ny * s, nz * s, d * s);
        if (n >= 3) next.push({ v, n });
      }
      pieces = next;
    };
    for (const l of this.lines) {
      const u = l.axis === 0 ? x : z, w = l.axis === 0 ? z : x;
      if (l.at <= u[0] + 0.02 || l.at >= u[1] - 0.02) continue;
      if (l.y0 === undefined ? w[1] > l.from && w[0] < l.to : w[0] > l.from && w[1] < l.to && y[1] > l.y0 + 0.05 && y[0] < l.y1! - 0.05) split(l.axis === 0 ? 1 : 0, 0, l.axis === 2 ? 1 : 0, l.at);
    }
    // A storey's line only matters to what runs up past it.
    for (const l of this.levels) if (l > y[0] + 0.02 && l < y[1] - 0.02) split(0, 1, 0, l);
    const whole = pieces.length === 1;
    for (const p of pieces) out(p.v, p.n, whole);
  }

  // ---- coming apart --------------------------------------------------------------------------------------------

  /** Off the static map, with nothing in its place. */
  hide(id: string): void { this.switchOff(this.index.get(id)!); }

  private switchOff(i: number): void {
    for (const r of this.runs[i]!) {
      const index = r.mesh.mesh?.geometry.index;
      if (!index) continue;
      (index.array as Uint16Array | Uint32Array).fill(0, r.start, r.start + r.count);
      index.addUpdateRange(r.start, r.count);
      index.needsUpdate = true;
      const lines = linesOf(r.mesh);
      if (lines) { lines.index.array.fill(lines.base, lines.start + r.start, lines.start + r.start + r.count); lines.index.needsUpdate = true; }
    }
    for (const f of this.fittings[i]!) if (f.collider.isEnabled()) { f.collider.setEnabled(false); this.shut.push(f.collider); }
  }

  private arrays(r: Run): GeometryArrays {
    const g = r.mesh.mesh!.geometry, a = (k: string) => (g.getAttribute(k) as THREE.BufferAttribute).array;
    return { p: a('position') as Float32Array, n: a('normal') as Float32Array, uv: a('uv') as Float32Array, c: a('color') as Uint8Array, idx: r.mesh.idx };
  }

  /** What the member looks like, relative to its centre, and off with it in the static map. */
  take(id: string): SkinPart[] {
    const i = this.index.get(id)!, { pos } = this.members[i]!.spec, turn = this.turns[i]!;
    const writers = new Map<Mat, Writer>();
    const v = poly[0];
    for (const r of this.runs[i]!) {
      if (!r.mesh.mesh) continue;
      const g = this.arrays(r);
      let w = writers.get(r.mesh.mat);
      if (!w) writers.set(r.mesh.mat, (w = new Writer()));
      for (let t = r.start; t < r.start + r.count; t += 3) {
        for (let k = 0; k < 3; k++) load(v, k, g, g.idx[t + k]!);
        this.localize(v, 3, pos, turn);
        w.fan(v, 3);
      }
    }
    this.switchOff(i);
    return [...writers].map(([mat, w]) => w.part(mat));
  }

  /** Height of the lowest thing a member is drawn with: the feet of a scaffold's tubes. */
  footOf(id: string): number {
    let y = Infinity;
    for (const r of this.runs[this.index.get(id)!]!) {
      if (!r.mesh.mesh) continue;
      const { p, idx } = this.arrays(r);
      for (let t = r.start; t < r.start + r.count; t++) y = Math.min(y, p[idx[t]! * 3 + 1]!);
    }
    return y;
  }

  private localize(v: Float32Array, n: number, pos: THREE.Vector3, turn: THREE.Quaternion | null): void {
    if (turn) _q.copy(turn).invert();
    for (let k = 0; k < n; k++) {
      const o = k * FLOATS;
      _v.set(v[o]! - pos.x, v[o + 1]! - pos.y, v[o + 2]! - pos.z);
      if (turn) {
        _v.applyQuaternion(_q);
        _n.set(v[o + 3]!, v[o + 4]!, v[o + 5]!).applyQuaternion(_q);
        v[o + 3] = _n.x; v[o + 4] = _n.y; v[o + 5] = _n.z;
      }
      v[o] = _v.x; v[o + 1] = _v.y; v[o + 2] = _v.z;
    }
  }

  /** The member's skin dealt out to its fracture cells, each relative to its own centre, with torn edges and rebar. */
  shatter(id: string, cells: readonly FracturePiece[], reinforced: boolean): SkinPart[][] {
    const i = this.index.get(id)!, m = this.members[i]!, { pos } = m.spec, turn = this.turns[i]!;
    const sources = this.runs[i]!.filter(r => r.mesh.mesh).map(r => ({ ...r, mat: r.mesh.mat, g: this.arrays(r) }));
    const out = this.cutUp(sources, pos, turn, cells, cells[0]!.half.getComponent(cells[0]!.plan.nAxis) - m.proud, m.spec.materialClass ?? 'concrete', reinforced);
    this.switchOff(i);
    return out;
  }

  /** The same for a panel that was never part of the map, its geometry about its own centre. */
  deal(parts: readonly SkinPart[], cells: readonly FracturePiece[], thickness: number, mat: MaterialClass, reinforced: boolean): SkinPart[][] {
    return this.cutUp(parts.map(p => ({ mat: p.mat, g: p, start: 0, count: p.idx.length, whole: false, x: 0, y: 0, z: 0 })), ORIGIN, null, cells, thickness, mat, reinforced);
  }

  private cutUp(
    sources: readonly (Omit<Run, 'mesh'> & { mat: Mat; g: GeometryArrays })[], pos: THREE.Vector3, turn: THREE.Quaternion | null,
    cells: readonly FracturePiece[], thickness: number, mat: MaterialClass, reinforced: boolean,
  ): SkinPart[][] {
    const { uAxis: U, vAxis: V, nAxis: N } = cells[0]!.plan;
    const out = cells.map(() => new Map<Mat, Writer>());
    const writer = (k: number, mat: Mat) => { let w = out[k]!.get(mat); if (!w) out[k]!.set(mat, (w = new Writer())); return w; };
    const torn = cells.map(c => fractureEdges(c, thickness, mat, reinforced));
    const [src, dst] = poly;
    const tri = new Float32Array(FLOATS * 3);
    for (const r of sources) {
      const { g } = r;
      if (r.whole) {
        // A desk or a sign goes with the piece under its foot, all of it.
        _v.set(r.x - pos.x, r.y - pos.y, r.z - pos.z);
        if (turn) _v.applyQuaternion(_q.copy(turn).invert());
        const k = nearestCell(cells, _v.getComponent(U), _v.getComponent(V)), w = writer(k, r.mat), c = cells[k]!.localOffset;
        for (let t = r.start; t < r.start + r.count; t += 3) {
          for (let j = 0; j < 3; j++) load(tri, j, g, g.idx[t + j]!);
          this.localize(tri, 3, pos, turn);
          for (let j = 0; j < 3; j++) { tri[j * FLOATS]! -= c.x; tri[j * FLOATS + 1]! -= c.y; tri[j * FLOATS + 2]! -= c.z; }
          w.fan(tri, 3);
        }
        continue;
      }
      for (let t = r.start; t < r.start + r.count; t += 3) {
        for (let j = 0; j < 3; j++) load(tri, j, g, g.idx[t + j]!);
        this.localize(tri, 3, pos, turn);
        const u0 = Math.min(tri[U]!, tri[FLOATS + U]!, tri[2 * FLOATS + U]!), u1 = Math.max(tri[U]!, tri[FLOATS + U]!, tri[2 * FLOATS + U]!);
        const v0 = Math.min(tri[V]!, tri[FLOATS + V]!, tri[2 * FLOATS + V]!), v1 = Math.max(tri[V]!, tri[FLOATS + V]!, tri[2 * FLOATS + V]!);
        const front = tri[N]! + tri[FLOATS + N]! + tri[2 * FLOATS + N]! > 0;
        for (let k = 0; k < cells.length; k++) {
          const cell = cells[k]!, cu = cell.localOffset.getComponent(U), cv = cell.localOffset.getComponent(V);
          const hu = cell.half.getComponent(U) + 0.3, hv = cell.half.getComponent(V) + 0.3;
          if (u1 < cu - hu || u0 > cu + hu || v1 < cv - hv || v0 > cv + hv) continue;
          const rim = front ? torn[k]!.front : torn[k]!.back, count = rim.length / 3;
          for (let s = 0; s < count; s++) {
            const a = s * 3, b = ((s + 1) % count) * 3;
            const au = rim[a]!, av = rim[a + 1]!, bu = rim[b]!, bv = rim[b + 1]!, open = rim[a + 2] === 0;
            // The sector between two spokes, closed by the torn edge unless that edge is the member's own end.
            if (!open && Math.max(cu, cu + au, cu + bu) < u0) continue;
            if (!open && Math.min(cu, cu + au, cu + bu) > u1) continue;
            if (!open && Math.max(cv, cv + av, cv + bv) < v0) continue;
            if (!open && Math.min(cv, cv + av, cv + bv) > v1) continue;
            src.set(tri);
            let n = clipUV(src, 3, dst, U, V, av, -au, cu, cv);
            if (n >= 3) n = clipUV(dst, n, src, U, V, -bv, bu, cu, cv); else continue;
            let from = src, to = dst;
            if (n >= 3 && !open) { n = clipUV(src, n, dst, U, V, bv - av, au - bu, cu + au, cv + av); from = dst; to = src; }
            void to;
            if (n < 3) continue;
            for (let j = 0; j < n; j++) { from[j * FLOATS]! -= cell.localOffset.x; from[j * FLOATS + 1]! -= cell.localOffset.y; from[j * FLOATS + 2]! -= cell.localOffset.z; }
            writer(k, r.mat).fan(from, n);
          }
        }
      }
    }
    return out.map((mats, k) => {
      const parts = [...mats].map(([mat, w]) => w.part(mat));
      parts.push(torn[k]!.edge);
      return parts;
    });
  }

  /** The collider the map made for this member. */
  collider(id: string): RAPIER.Collider {
    return this.members[this.index.get(id)!]!.collider;
  }

  // ---- loose geometry ------------------------------------------------------------------------------------------

  /** Draws loose geometry where it stands. Returns the way to take it back out. */
  place(parts: readonly SkinPart[], at: THREE.Vector3, turn: THREE.Quaternion): Placed {
    return parts.filter(p => p.idx.length > 0).map(p => {
      let list = this.loose.get(p.mat);
      if (!list) this.loose.set(p.mat, (list = []));
      let l = list.find(o => o.takes(p.p.length / 3));
      if (!l) {
        list.push((l = new Loose(this.material(p.mat), p.mat, list.length ? FULL / 4 : 4096)));
        this.root.add(l.mesh);
      }
      return l.add(p, at, turn);
    });
  }

  remove(placed: Placed): void {
    for (const s of placed) s.from.remove(s);
  }

  /** A body of its own, for the time it falls: one mesh, its `most` largest materials and the rest painted in with them. */
  body(parts: readonly SkinPart[], most = 3): THREE.Mesh {
    const by = parts.filter(p => p.idx.length > 0), size = new Map<Mat, number>();
    for (const p of by) if (p.mat !== 'glass') size.set(p.mat, (size.get(p.mat) ?? 0) + p.idx.length);
    const kept = [...size.keys()].sort((a, b) => size.get(b)! - size.get(a)!).slice(0, most);
    let nv = 0, ni = 0;
    for (const p of by) { nv += p.p.length / 3; ni += p.idx.length; }
    const g = new THREE.BufferGeometry(), pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), uv = new Float32Array(nv * 2), c = new Uint8Array(nv * 4), idx = new Uint32Array(ni);
    let v = 0, i = 0;
    const lists = kept.map((k, at) => by.filter(p => p.mat === k || (at === 0 && !kept.includes(p.mat))));
    lists.forEach((list, slot) => {
      const start = i;
      for (const p of list) {
        pos.set(p.p, v * 3); nor.set(p.n, v * 3); uv.set(p.uv, v * 2); c.set(p.c, v * 4);
        for (let k = 0; k < p.idx.length; k++) idx[i++] = p.idx[k]! + v;
        v += p.p.length / 3;
      }
      g.addGroup(start, i - start, slot);
    });
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(c, 4, true));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.computeBoundingSphere();
    return new THREE.Mesh(g, kept.map(m => this.material(m)));
  }

  /** Everything back as it was built. */
  reset(): void {
    this.members.forEach((_, i) => {
      for (const r of this.runs[i]!) {
        const index = r.mesh.mesh?.geometry.index;
        if (!index) continue;
        (index.array as Uint16Array | Uint32Array).set(r.mesh.idx.subarray(r.start, r.start + r.count), r.start);
        const lines = linesOf(r.mesh);
        if (lines) for (let k = r.start; k < r.start + r.count; k++) lines.index.array[lines.start + k] = r.mesh.idx[k]! + lines.base;
      }
    });
    for (const m of this.meshes) {
      const index = m.mesh?.geometry.index;
      if (!index) continue;
      index.clearUpdateRanges();
      index.needsUpdate = true;
      const lines = linesOf(m);
      if (lines) lines.index.needsUpdate = true;
    }
    for (const m of this.members) m.collider.setEnabled(true);
    for (const c of this.shut) c.setEnabled(true);
    this.shut.length = 0;
    for (const list of this.loose.values()) for (const l of list) l.clear();
  }

  dispose(): void {
    for (const list of this.loose.values()) for (const l of list) l.mesh.geometry.dispose();
  }

  /** For tests: triangles per member in the static meshes, and fittings' colliders. */
  census(id: string): { triangles: number; fittings: number } {
    const i = this.index.get(id)!;
    return { triangles: this.runs[i]!.reduce((n, r) => n + r.count / 3, 0), fittings: this.fittings[i]!.length };
  }
}

/** `clip` in the panel's own plane, about a point: keeps a*(u-u0) + b*(v-v0) <= 0. */
function clipUV(src: Float32Array, n: number, dst: Float32Array, U: number, V: number, a: number, b: number, u0: number, v0: number): number {
  const k = [0, 0, 0];
  k[U] = a; k[V] = b;
  return clip(src, n, dst, k[0]!, k[1]!, k[2]!, a * u0 + b * v0);
}

function nearestCell(cells: readonly FracturePiece[], u: number, v: number): number {
  let best = 0, d = Infinity;
  cells.forEach((c, k) => {
    const du = c.localOffset.getComponent(c.plan.uAxis) - u, dv = c.localOffset.getComponent(c.plan.vAxis) - v, e = du * du + dv * dv;
    if (e < d) { d = e; best = k; }
  });
  return best;
}

interface Slot { from: Loose; v0: number; nv: number; i0: number; ni: number }
export type Placed = Slot[];

/**
 * Points in one mesh of the pool, about. Growing means copying it all and sending it all again, which for the half million
 * points a fallen tower leaves in one material was 40 ms in one frame. This much is 2.
 */
const FULL = 65536;
const EVERYWHERE = new THREE.Sphere(new THREE.Vector3(), 1e4);

/** Standing remains and settled debris of one material, in a single growing mesh. */
class Loose {
  readonly mesh: THREE.Mesh;
  private nv = 0;
  private ni = 0;
  private dead = 0;
  private readonly slots = new Set<Slot>();

  constructor(material: THREE.Material, mat: Mat, room: number) {
    this.mesh = new THREE.Mesh(this.buffers(room, room * 2), material);
    this.mesh.name = `structure-loose:${mat}`;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    const casts = mat !== 'glass' && !isFlat(mat) && !isEmissive(mat);
    this.mesh.castShadow = casts;
    this.mesh.receiveShadow = casts || mat === 'print' || mat === 'hoarding';
    this.mesh.userData.staticShadow = casts;
  }

  private buffers(verts: number, indices: number): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(verts * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(verts * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(new Uint32Array(indices), 1));
    g.setDrawRange(0, 0);
    // It is never culled, and measuring it for the draw order goes through every point.
    g.boundingSphere = EVERYWHERE;
    return g;
  }

  /** There is room for `nv` more, now or by growing or closing up. An empty one takes anything. */
  takes(nv: number): boolean {
    return !this.nv || this.nv + nv <= FULL || (this.dead > this.nv / 2 && this.nv - this.dead + nv <= FULL);
  }

  add(p: SkinPart, at: THREE.Vector3, turn: THREE.Quaternion): Slot {
    const nv = p.p.length / 3, ni = p.idx.length;
    this.reserve(nv, ni);
    const g = this.mesh.geometry, v0 = this.nv, i0 = this.ni;
    const pos = g.getAttribute('position') as THREE.BufferAttribute, nor = g.getAttribute('normal') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute, c = g.getAttribute('color') as THREE.BufferAttribute, index = g.index!;
    const P = pos.array as Float32Array, N = nor.array as Float32Array;
    if (turn.w === 1) {
      for (let k = 0, o = v0 * 3; k < nv * 3; k += 3, o += 3) { P[o] = p.p[k]! + at.x; P[o + 1] = p.p[k + 1]! + at.y; P[o + 2] = p.p[k + 2]! + at.z; }
      N.set(p.n, v0 * 3);
    } else for (let k = 0; k < nv; k++) {
      _v.fromArray(p.p, k * 3).applyQuaternion(turn).add(at).toArray(P, (v0 + k) * 3);
      _n.fromArray(p.n, k * 3).applyQuaternion(turn).toArray(N, (v0 + k) * 3);
    }
    (uv.array as Float32Array).set(p.uv, v0 * 2);
    (c.array as Uint8Array).set(p.c, v0 * 4);
    const I = index.array as Uint32Array;
    for (let k = 0; k < ni; k++) I[i0 + k] = p.idx[k]! + v0;
    pos.addUpdateRange(v0 * 3, nv * 3); nor.addUpdateRange(v0 * 3, nv * 3); uv.addUpdateRange(v0 * 2, nv * 2); c.addUpdateRange(v0 * 4, nv * 4); index.addUpdateRange(i0, ni);
    for (const a of [pos, nor, uv, c, index]) a.needsUpdate = true;
    this.nv += nv; this.ni += ni;
    g.setDrawRange(0, this.ni);
    const slot: Slot = { from: this, v0, nv, i0, ni };
    this.slots.add(slot);
    return slot;
  }

  remove(s: Slot): void {
    if (!this.slots.delete(s)) return;
    const index = this.mesh.geometry.index!;
    (index.array as Uint32Array).fill(0, s.i0, s.i0 + s.ni);
    index.addUpdateRange(s.i0, s.ni);
    index.needsUpdate = true;
    this.dead += s.nv;
  }

  /** Room for more: close the gaps the fallen left if they are half of it, else twice the size. */
  private reserve(nv: number, ni: number): void {
    const old = this.mesh.geometry, cap = (old.getAttribute('position') as THREE.BufferAttribute).count, icap = old.index!.count;
    if (this.nv + nv <= cap && this.ni + ni <= icap) return;
    const live = this.nv - this.dead, tight = this.dead > this.nv / 2;
    let v = cap, i = icap;
    while (v < (tight ? live : this.nv) + nv) v *= 2;
    while (i < (tight ? this.ni * live / this.nv : this.ni) + ni) i *= 2;
    const g = this.buffers(v, i);
    const get = (from: THREE.BufferGeometry, k: string) => (from.getAttribute(k) as THREE.BufferAttribute).array as Float32Array;
    const A = old.index!.array as Uint32Array, I = g.index!.array as Uint32Array;
    let nv1 = 0, ni1 = 0;
    for (const s of this.slots) {
      for (const [k, w] of [['position', 3], ['normal', 3], ['uv', 2], ['color', 4]] as const) get(g, k).set(get(old, k).subarray(s.v0 * w, (s.v0 + s.nv) * w), nv1 * w);
      for (let k = 0; k < s.ni; k++) I[ni1 + k] = A[s.i0 + k]! - s.v0 + nv1;
      s.v0 = nv1; s.i0 = ni1;
      nv1 += s.nv; ni1 += s.ni;
    }
    this.nv = nv1; this.ni = ni1; this.dead = 0;
    g.setDrawRange(0, ni1);
    old.dispose();
    this.mesh.geometry = g;
  }

  clear(): void {
    this.slots.clear();
    this.nv = this.ni = this.dead = 0;
    this.mesh.geometry.setDrawRange(0, 0);
  }
}
