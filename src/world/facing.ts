/**
 * Breakaway facing: the stone, tile, plaster and board on walls, columns and ceilings chips off where rounds land and shows what is
 * under it (rough concrete, block, studs, the ceiling void).
 *
 * It knows places, not meshes: a map lists its flat faces (`FacingSpec`), a hit is looked up by its point, and the damage is drawn over
 * whatever stands there. So it works the same on a merged wall and on a wall made of falling pieces, and touches no collider.
 *
 * A face is cut into tiles of CELLS x CELLS cells. A cell is a Voronoi site, jittered by its place, so holes have ragged edges that
 * never repeat and carry on across tiles. Every hit adds to the cells round it (`hit`); past its strength a cell is off. One instanced
 * quad per damaged tile reads its cells from one small texture and discards everything that is still whole, so an untouched map pays
 * nothing and a wrecked one a single draw. The hole's depth, its broken edge and the backing are worked out in the shader.
 *
 * Co-op: the host's cells are the truth (`drain`, `state`, `adopt`); a guest breaks its own hits at once and takes the host's on top.
 */
import * as THREE from 'three';
import { CG, type Ctx, type ImpactSurface } from '../core/contracts';
import type { Debris, DebrisMat } from './debris';

export type FaceKind = 'stone' | 'tile' | 'plaster' | 'drywall' | 'ceiling';
export type Backing = 'concrete' | 'block' | 'studs' | 'void';
type Rgb = readonly [number, number, number];

/** A flat face. `u` runs along x (or z on a face looking along x), `v` runs up (or along z on a ceiling). World metres. */
export interface FacingSpec {
  axis: 'x' | 'y' | 'z';
  sign: 1 | -1;
  /** The visible face's coordinate on `axis`. */
  at: number;
  u0: number; u1: number; v0: number; v1: number;
  holes?: readonly { u0: number; u1: number; v0: number; v1: number }[];
  kind: FaceKind;
  backing: Backing;
  /** What the wall is painted, linear, as its geometry is tinted. `low` is the band under `lowTo`. */
  tint: Rgb;
  low?: Rgb;
  lowTo?: number;
  /** How far the damage is drawn off the face: just past the trim that stands on it (rails, slats). */
  proud?: number;
  /** A hung ceiling: loose panels lie side by side in each 1.2 m tile. One that has lost enough falls, or hangs by an edge. */
  panels?: 1 | 2;
  thick?: number;
}

export const FacingTuning = {
  cell: 0.08,
  /** Damaged tiles at once, by graphics level. The one hit longest ago heals first. */
  tiles: [128, 256, 512, 512] as readonly number[],
  /** Damage a cell takes before it comes off. */
  strength: { stone: 21, tile: 17, plaster: 16, drywall: 13, ceiling: 9 } as Record<FaceKind, number>,
  thick: { stone: 0.032, tile: 0.02, plaster: 0.022, drywall: 0.016, ceiling: 0.02 } as Record<FaceKind, number>,
  /** Share of a blast's radius that strips facing, and the most tiles one blast works on. */
  blastReach: 0.55,
  blastTiles: 26,
  /** Pieces one hit throws, at most. */
  pieces: 3,
  /** Share of a ceiling panel shot away before the rest of it lets go, and the share of those that stay hanging. */
  sag: 0.08,
  hang: 0.4,
};

const N = 15;
const APRON = N + 2;
const COLS = 32;
const SLOTS = 512;
const WIDTH = COLS * APRON;
const HEIGHT = (SLOTS / COLS) * APRON;
const OFF = 255;
/** Not there at all: a hole in the face, or its wall has gone. */
const GONE = 254;
const TILE = N * FacingTuning.cell;
const KINDS: readonly FaceKind[] = ['stone', 'tile', 'plaster', 'drywall', 'ceiling'];
const BACKINGS: readonly Backing[] = ['concrete', 'block', 'studs', 'void'];
const DEBRIS: Record<FaceKind, DebrisMat> = { stone: 'concrete', tile: 'concrete', plaster: 'plaster', drywall: 'plaster', ceiling: 'plaster' };
/** Broken stone and board are paler than their face. */
const CORE: Record<FaceKind, Rgb> = { stone: [0.74, 0.69, 0.6], tile: [0.62, 0.42, 0.3], plaster: [0.72, 0.7, 0.66], drywall: [0.84, 0.82, 0.76], ceiling: [0.66, 0.65, 0.62] };
/** `key` = face, tile across, tile up. A wall is at most 256 tiles long and 64 high. */
const KEY_V = 64, KEY_U = 256;

interface Surface extends FacingSpec {
  id: number;
  nu: number;
  nv: number;
  /** Where the wall behind has gone. */
  gone: { u0: number; u1: number; v0: number; v1: number }[];
}

interface Tile {
  slot: number;
  key: number;
  surface: Surface;
  tu: number;
  tv: number;
  cells: Uint8Array;
  off: number;
  touched: number;
  dirty: boolean;
}

const _p = new THREE.Vector3(), _n = new THREE.Vector3(), _q = new THREE.Quaternion(), _h = new THREE.Vector3(), _vel = new THREE.Vector3();
const _e = new THREE.Euler();
const _ray = { distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), collider: null as unknown };

/** 0..1 for a cell anywhere on a face: the same on every screen and every run. */
function hash(a: number, b: number, c: number): number {
  let h = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(c, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1103515245);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Cells come in plates of about three across, in a loose brickwork: what breaks together. */
const plate = (a: number, b: number, id: number): number => hash(Math.floor((a + (b >> 1) % 3) / 3), Math.floor((b + (a >> 2) % 2) / 3), id + 5);
const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

/** Cells one round changed, as texels: where, what was there, what is now. For the bullet camera, which shows the wall before the round gets to it. */
export type CellWear = number[];

export class Facing {
  /** Set while a round is at a wall: `set` writes down what it changes. */
  noting: CellWear | null = null;
  readonly root: THREE.Mesh;
  readonly stats = { hits: 0, off: 0, tiles: 0, healed: 0 };
  private readonly surfaces: Surface[];
  private readonly byAxis: Record<'x' | 'y' | 'z', Surface[]> = { x: [], y: [], z: [] };
  private readonly tiles = new Map<number, Tile>();
  private readonly free: number[] = [];
  private readonly pool: Tile[];
  private readonly data = new Uint8Array(WIDTH * HEIGHT * 4);
  private readonly texture: THREE.DataTexture;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly attrs: Record<'iAt' | 'iRect' | 'iLook' | 'iTint' | 'iPlace', THREE.InstancedBufferAttribute>;
  private clock = 0;
  private rowLo = HEIGHT;
  private rowHi = -1;
  private readonly changed = new Set<Tile>();
  /** Set in co-op, where `drain` is read (net/world/props.ts). */
  tracking = false;

  constructor(private readonly ctx: Ctx, specs: readonly FacingSpec[], private readonly debris: Debris) {
    this.surfaces = specs.map((s, id) => ({ ...s, id, nu: Math.ceil((s.u1 - s.u0) / TILE), nv: Math.ceil((s.v1 - s.v0) / TILE), gone: [] }));
    for (const s of this.surfaces) this.byAxis[s.axis].push(s);
    this.pool = Array.from({ length: SLOTS }, (_, slot) => ({
      slot, key: -1, surface: this.surfaces[0]!, tu: 0, tv: 0, cells: new Uint8Array(N * N), off: 0, touched: 0, dirty: false,
    }));
    for (let i = SLOTS - 1; i >= 0; i--) this.free.push(i);
    this.texture = new THREE.DataTexture(this.data, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.UnsignedByteType);
    this.texture.needsUpdate = true;
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const attr = (n: number) => new THREE.InstancedBufferAttribute(new Float32Array(SLOTS * n), n).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.attrs = { iAt: attr(4), iRect: attr(4), iLook: attr(4), iTint: attr(3), iPlace: attr(2) };
    for (const [name, a] of Object.entries(this.attrs)) g.setAttribute(name, a);
    g.instanceCount = 0;
    const m = facingMaterial(this.texture);
    const patched = ctx.render?.materials?.patch?.(m);
    this.root = new THREE.Mesh(g, patched instanceof THREE.Material ? patched : m);
    this.root.name = 'facing';
    this.root.frustumCulled = false;
    this.root.matrixAutoUpdate = false;
    this.root.receiveShadow = true;
    this.root.visible = false;
  }

  /** The face at `p`, if one is within reach of it. */
  private find(p: THREE.Vector3, reach = 0.12): Surface | null {
    let best: Surface | null = null, near = reach;
    for (const axis of ['x', 'y', 'z'] as const) {
      const w = p[axis], u = axis === 'x' ? p.z : p.x, v = axis === 'y' ? p.z : p.y;
      for (const s of this.byAxis[axis]) {
        const d = Math.abs(w - s.at);
        if (d < near && u >= s.u0 && u <= s.u1 && v >= s.v0 && v <= s.v1) { near = d; best = s; }
      }
    }
    return best;
  }

  private solid(s: Surface, u: number, v: number): boolean {
    if (u < s.u0 || u > s.u1 || v < s.v0 || v > s.v1) return false;
    if (s.holes) for (const h of s.holes) if (u > h.u0 && u < h.u1 && v > h.v0 && v < h.v1) return false;
    for (const h of s.gone) if (u > h.u0 && u < h.u1 && v > h.v0 && v < h.v1) return false;
    return true;
  }

  /** True where the facing is already off and the backing shows. */
  bare(p: THREE.Vector3): Backing | null {
    const s = this.surfaces.length ? this.find(p) : null;
    if (!s) return null;
    const cu = Math.floor(((s.axis === 'x' ? p.z : p.x) - s.u0) / FacingTuning.cell), cv = Math.floor(((s.axis === 'y' ? p.z : p.y) - s.v0) / FacingTuning.cell);
    const t = this.tiles.get(this.key(s, Math.floor(cu / N), Math.floor(cv / N)));
    return t && t.cells[(cv % N) * N + (cu % N)] === OFF ? s.backing : null;
  }

  /** What a round meets on the face at `p`: its finish, or what shows where that is gone. Null off any face, and in a doorway. */
  finish(p: THREE.Vector3): ImpactSurface | null {
    const s = this.surfaces.length ? this.find(p) : null;
    if (!s || !this.solid(s, s.axis === 'x' ? p.z : p.x, s.axis === 'y' ? p.z : p.y)) return null;
    const bare = this.bare(p);
    if (bare) return bare === 'studs' || bare === 'void' ? 'drywall' : 'concrete';
    return s.kind === 'drywall' ? 'drywall' : s.kind === 'plaster' || s.kind === 'ceiling' ? 'plaster' : 'stone';
  }

  private key(s: Surface, tu: number, tv: number): number {
    return (s.id * KEY_U + tu) * KEY_V + tv;
  }

  /** A round's or a blade's hit at `p`. Returns the cells it knocked off. `quiet` throws no pieces. */
  hit(p: THREE.Vector3, amount: number, quiet = false): number {
    const s = this.surfaces.length && amount > 0 ? this.find(p) : null;
    if (!s) return 0;
    this.stats.hits++;
    const r = THREE.MathUtils.clamp(0.084 * Math.sqrt(amount / 30), 0.036, 0.36);
    return this.wear(s, s.axis === 'x' ? p.z : p.x, s.axis === 'y' ? p.z : p.y, r, amount, quiet ? 0 : FacingTuning.pieces, r);
  }

  /** Adds damage round (u, v), falling off over `r`; sheds what gives way. */
  private wear(s: Surface, u: number, v: number, r: number, amount: number, pieces: number, push: number): number {
    const c = FacingTuning.cell, reach = r * 1.9, strength = FacingTuning.strength[s.kind];
    const a0 = Math.floor((u - reach - s.u0) / c), a1 = Math.floor((u + reach - s.u0) / c);
    const b0 = Math.floor((v - reach - s.v0) / c), b1 = Math.floor((v + reach - s.v0) / c);
    let off = 0, thrown = 0;
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      const cu = s.u0 + (a + 0.2 + 0.6 * hash(a, b, s.id)) * c, cv = s.v0 + (b + 0.2 + 0.6 * hash(b, a, s.id + 977)) * c;
      if (!this.solid(s, cu, cv)) continue;
      const d2 = ((cu - u) ** 2 + (cv - v) ** 2) / (r * r);
      if (d2 > 3.6) continue;
      const tough = strength * (0.65 + 0.7 * hash(a * 3 + 1, b, s.id + 31));
      const add = (amount * Math.exp(-d2) * 200) / tough;
      if (add < 3) continue;
      const t = this.tile(s, Math.floor(a / N), Math.floor(b / N));
      if (!t) continue;
      t.touched = ++this.clock;
      const i = (b % N) * N + (a % N), was = t.cells[i]!;
      if (was >= GONE) continue;
      const now = Math.min(GONE - 1, was + add);
      if (was + add < 200) { this.set(t, i, now); continue; }
      this.set(t, i, OFF);
      off++;
      if (thrown < pieces) { thrown++; this.shed(s, cu, cv, push); }
      // Its plate cracks with it: the cells it shares a clump with are left half off, so the next round brings down the lot.
      for (const [x, y] of BESIDE) {
        if (plate(a, b, s.id) !== plate(a + x, b + y, s.id)) continue;
        const beside = this.at(s, a + x, b + y), j = ((b + y) % N) * N + ((a + x) % N);
        if (beside && beside.cells[j]! < 150) this.set(beside, j, Math.min(199, beside.cells[j]! + 60 + amount));
      }
    }
    if (off) {
      off += this.trim(s, a0 - 1, a1 + 1, b0 - 1, b1 + 1);
      if (pieces) this.veil(s, u, v, 1);
    }
    if (off && s.panels) for (let tv = Math.max(0, Math.floor(b0 / N)); tv <= Math.floor(b1 / N); tv++) for (let tu = Math.max(0, Math.floor(a0 / N)); tu <= Math.floor(a1 / N); tu++) {
      const t = this.tiles.get(this.key(s, tu, tv));
      if (t) off += this.sag(t);
    }
    this.stats.off += off;
    return off;
  }

  /** Dust that hangs where the face broke. */
  private veil(s: Surface, u: number, v: number, size: number): void {
    _n.set(0, 0, 0)[s.axis] = s.sign;
    this.ctx.fx?.haze?.(this.point(s, u, v, 0.05, _p), _n, size);
  }

  /** A cell left hanging by one side or none goes with its neighbours: no lone crumbs stuck in a hole. */
  private trim(s: Surface, a0: number, a1: number, b0: number, b1: number): number {
    let off = 0;
    for (let b = b0; b <= b1; b++) for (let a = a0; a <= a1; a++) {
      const t = this.at(s, a, b);
      if (!t) continue;
      const i = (b % N) * N + (a % N);
      if (t.cells[i]! >= GONE) continue;
      const open = +this.isOff(s, a - 1, b) + +this.isOff(s, a + 1, b) + +this.isOff(s, a, b - 1) + +this.isOff(s, a, b + 1);
      if (open < 3) continue;
      this.set(t, i, OFF);
      off++;
    }
    return off;
  }

  /** The panels of a hung ceiling that have lost too much let go: the rest of each falls in plates, or hangs by one edge. */
  private sag(t: Tile): number {
    const s = t.surface, panels = s.panels!, c = FacingTuning.cell;
    let fell = 0;
    for (let k = 0; k < panels; k++) {
      const y0 = Math.floor((k * N) / panels), y1 = Math.floor(((k + 1) * N) / panels);
      let gone = 0, left = 0;
      for (let i = y0 * N; i < y1 * N; i++) if (t.cells[i] === OFF) gone++; else if (t.cells[i]! < GONE) left++;
      if (!left || gone < (gone + left) * FacingTuning.sag) continue;
      for (let i = y0 * N; i < y1 * N; i++) if (t.cells[i]! < GONE) this.set(t, i, OFF);
      fell += left;
      const { fx, audio } = this.ctx, u = s.u0 + (t.tu + 0.5) * TILE, v = s.v0 + (t.tv * N + (y0 + y1) / 2) * c, deep = ((y1 - y0) * c) / 2, thick = (s.thick ?? FacingTuning.thick[s.kind]) * 0.6;
      const roll = hash(t.key, k, 17), hangs = roll < FacingTuning.hang;
      if (hangs) {
        // By one edge, down at an angle, swung a little off square.
        const e = roll < FacingTuning.hang / 2 ? 1 : -1, turn = e * (0.9 + 1.2 * roll);
        _q.setFromEuler(_e.set(turn, 0, (hash(k, t.key, 5) - 0.5) * 0.2));
        _h.set(TILE * 0.46, thick, deep * 0.9);
        this.point(s, u, v - e * deep, 0.03, _p).add(_vel.set(0, 0, e * deep * 0.9).applyQuaternion(_q));
        this.debris.hang(DEBRIS[s.kind], _p, _q, _h, s.tint);
      }
      for (let i = hangs ? 2 : 0; i < 4; i++) {
        this.point(s, u + (hash(t.key, i, 3) - 0.5) * TILE * 0.7, v + (hash(t.key, i, 4) - 0.5) * deep, 0.05, _p);
        _q.setFromEuler(_e.set((hash(i, t.key, 6) - 0.5) * 0.8, hash(i, t.key, 7) * 6.28, (hash(i, t.key, 8) - 0.5) * 0.8));
        _h.set(0.19 + 0.16 * hash(t.key, i, 9), thick, 0.13 + 0.1 * hash(t.key, i, 10));
        _vel.set((hash(t.key, i, 11) - 0.5) * 0.7, -0.4, (hash(t.key, i, 12) - 0.5) * 0.7);
        this.debris.throw(DEBRIS[s.kind], _p, _q, _h, _vel, 3, i % 2 ? s.tint : CORE[s.kind]);
      }
      this.point(s, u, v, 0.15, _p);
      fx?.smoke?.(_p, 0x9b9890, 1.1, 2.2);
      fx?.chips?.(_p, 0xc9c6bc, 18);
      this.veil(s, u, v, 1.2);
      audio?.play?.('body_thud', { position: _p, pitch: 1.35, volume: 0.6, pitchJitter: 0.15 });
    }
    return fell;
  }

  private at(s: Surface, a: number, b: number): Tile | undefined {
    return a < 0 || b < 0 ? undefined : this.tiles.get(this.key(s, Math.floor(a / N), Math.floor(b / N)));
  }

  private isOff(s: Surface, a: number, b: number): boolean {
    const t = this.at(s, a, b);
    return !!t && t.cells[(b % N) * N + (a % N)] === OFF;
  }

  /** A blast at `center`: strips the faces that look at it, ragged at the edge, out to a share of its radius. */
  blast(center: THREE.Vector3, radius: number, amount: number): void {
    const R = radius * FacingTuning.blastReach;
    let budget = FacingTuning.blastTiles, pieces = 14;
    for (const s of this.surfaces) {
      const gap = (center[s.axis] - s.at) * s.sign;
      if (gap < -0.05 || gap > R || budget <= 0) continue;
      const u = s.axis === 'x' ? center.z : center.x, v = s.axis === 'y' ? center.z : center.y;
      const disc = Math.sqrt(R * R - gap * gap);
      if (u + disc < s.u0 || u - disc > s.u1 || v + disc < s.v0 || v - disc > s.v1) continue;
      const tu0 = Math.max(0, Math.floor((u - disc - s.u0) / TILE)), tu1 = Math.min(s.nu - 1, Math.floor((u + disc - s.u0) / TILE));
      const tv0 = Math.max(0, Math.floor((v - disc - s.v0) / TILE)), tv1 = Math.min(s.nv - 1, Math.floor((v + disc - s.v0) / TILE));
      for (let tv = tv0; tv <= tv1 && budget > 0; tv++) for (let tu = tu0; tu <= tu1 && budget > 0; tu++) {
        const mu = THREE.MathUtils.clamp(u, s.u0 + tu * TILE, s.u0 + (tu + 1) * TILE), mv = THREE.MathUtils.clamp(v, s.v0 + tv * TILE, s.v0 + (tv + 1) * TILE);
        if (Math.hypot(mu - u, mv - v) > disc) continue;
        this.point(s, s.u0 + (tu + 0.5) * TILE, s.v0 + (tv + 0.5) * TILE, 0.12, _p);
        if (this.hidden(center, _p)) continue;
        budget--;
        this.veil(s, s.u0 + (tu + 0.5) * TILE, s.v0 + (tv + 0.5) * TILE, 1.3);
        const t = this.tile(s, tu, tv);
        if (!t) continue;
        t.touched = ++this.clock;
        for (let i = 0; i < N * N; i++) {
          if (t.cells[i]! >= GONE) continue;
          const a = tu * N + (i % N), b = tv * N + Math.floor(i / N);
          const du = s.u0 + (a + 0.5) * FacingTuning.cell - u, dv = s.v0 + (b + 0.5) * FacingTuning.cell - v;
          const near = 1 - Math.sqrt(du * du + dv * dv + gap * gap) / R;
          if (near <= 0) continue;
          // Clumps of cells share a strength, so the edge breaks into plates and not into dust.
          const tough = FacingTuning.strength[s.kind] * (0.5 + 2.6 * plate(a, b, s.id) + 0.7 * hash(a, b, s.id));
          const add = (amount * near * near * 200) / tough;
          if (t.cells[i]! + add < 200) { this.set(t, i, Math.min(GONE - 1, t.cells[i]! + add)); continue; }
          this.set(t, i, OFF);
          this.stats.off++;
          if (pieces > 0 && hash(a, b, this.clock) > 0.93) { pieces--; this.shed(s, u + du, v + dv, 0.3); }
        }
        if (s.panels) this.stats.off += this.sag(t);
      }
    }
  }

  private hidden(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const cast = this.ctx.physics?.raycastInto;
    if (!cast) return false;
    _n.subVectors(to, from);
    const len = _n.length();
    if (len < 0.3) return false;
    return cast.call(this.ctx.physics, from, _n.divideScalar(len), len - 0.25, CG.World, _ray as never);
  }

  private point(s: Surface, u: number, v: number, off: number, out: THREE.Vector3): THREE.Vector3 {
    const w = s.at + s.sign * off;
    return s.axis === 'x' ? out.set(w, v, u) : s.axis === 'z' ? out.set(u, v, w) : out.set(u, w, v);
  }

  /** A jagged flake falls off the face, thrown out of it by the hit. */
  private shed(s: Surface, u: number, v: number, push: number): void {
    const size = FacingTuning.cell * (0.32 + Math.random() * 0.5);
    this.point(s, u, v, 0.05, _p);
    _n.set(0, 0, 0)[s.axis] = s.sign;
    _q.setFromEuler(_e.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28));
    _h.set(size, size * (0.5 + Math.random() * 0.6), Math.min(size * 0.5, (s.thick ?? FacingTuning.thick[s.kind]) * 0.7));
    _vel.set(Math.random() - 0.5, Math.random() * 0.9 - 0.1, Math.random() - 0.5).multiplyScalar(1.6).addScaledVector(_n, 0.9 + Math.random() * (1.2 + push * 9));
    const core = CORE[s.kind], face = s.low && s.lowTo !== undefined && v < s.lowTo ? s.low : s.tint, k = Math.random() < 0.45 ? 0.75 : 0;
    this.debris.throw(DEBRIS[s.kind], _p, _q, _h, _vel, 9, [core[0] + (face[0] - core[0]) * k, core[1] + (face[1] - core[1]) * k, core[2] + (face[2] - core[2]) * k]);
  }

  /** The wall behind this box has gone (or fallen): its damage goes with it and nothing here can chip again until `reset`. */
  drop(box: THREE.Box3): void {
    for (const axis of ['x', 'y', 'z'] as const) {
      const U = axis === 'x' ? 'z' : 'x', V = axis === 'y' ? 'z' : 'y', u0 = box.min[U], u1 = box.max[U], v0 = box.min[V], v1 = box.max[V];
      for (const s of this.byAxis[axis]) {
        if (s.at < box.min[axis] - 0.15 || s.at > box.max[axis] + 0.15 || u1 < s.u0 || u0 > s.u1 || v1 < s.v0 || v0 > s.v1) continue;
        // Kept: a later blast would otherwise draw a chipped face where nothing stands.
        // A cell goes if any of it was on the piece: one whose middle is on the line between two belongs to both.
        const edge = FacingTuning.cell / 2;
        s.gone.push({ u0: u0 - edge, u1: u1 + edge, v0: v0 - edge, v1: v1 + edge });
        for (const t of this.tiles.values()) if (t.surface === s) for (let i = 0; i < N * N; i++) {
          const u = s.u0 + (t.tu * N + (i % N) + 0.5) * FacingTuning.cell, v = s.v0 + (t.tv * N + Math.floor(i / N) + 0.5) * FacingTuning.cell;
          if (t.cells[i] !== GONE && !this.solid(s, u, v)) this.set(t, i, GONE);
        }
      }
    }
  }

  // ---- tiles ---------------------------------------------------------------------------------------------------

  private tile(s: Surface, tu: number, tv: number): Tile | null {
    if (tu < 0 || tv < 0 || tu >= s.nu || tv >= s.nv) return null;
    const key = this.key(s, tu, tv);
    const have = this.tiles.get(key);
    if (have) return have;
    const cap = FacingTuning.tiles[(this.ctx.render as { qualityLevel?: number } | undefined)?.qualityLevel ?? 3] ?? SLOTS;
    while (this.tiles.size >= cap) {
      let old: Tile | null = null;
      for (const t of this.tiles.values()) if (!old || t.touched < old.touched) old = t;
      this.release(old!);
      this.stats.healed++;
    }
    const t = this.pool[this.free.pop()!]!;
    Object.assign(t, { key, surface: s, tu, tv, off: 0, touched: ++this.clock });
    this.tiles.set(key, t);
    this.stats.tiles = this.tiles.size;
    for (let i = 0; i < N * N; i++) {
      const u = s.u0 + (tu * N + (i % N) + 0.5) * FacingTuning.cell, v = s.v0 + (tv * N + Math.floor(i / N) + 0.5) * FacingTuning.cell;
      t.cells[i] = this.solid(s, u, v) ? 0 : GONE;
    }
    // The whole slot, with a border of the neighbours' cells, so an edge that crosses tiles meets.
    for (let y = -1; y <= N; y++) for (let x = -1; x <= N; x++) {
      const a = tu * N + x, b = tv * N + y, o = this.texel(t.slot, x, y);
      this.data[o] = 255 * (0.2 + 0.6 * hash(a, b, s.id));
      this.data[o + 1] = 255 * (0.2 + 0.6 * hash(b, a, s.id + 977));
      const inside = x >= 0 && y >= 0 && x < N && y < N;
      const other = inside ? t : this.at(s, a, b);
      this.data[o + 2] = other ? other.cells[((b % N) + N) % N * N + ((a % N) + N) % N]! : 0;
      // A border drawn from a cell this same round has already changed goes back with it.
      if (this.noting && other && other !== t) {
        const from = this.texel(other.slot, ((a % N) + N) % N, ((b % N) + N) % N) + 2;
        for (let k = 0; k < this.noting.length; k += 3) if (this.noting[k] === from) { this.noting.push(o + 2, this.noting[k + 1]!, this.data[o + 2]!); break; }
      }
      this.data[o + 3] = 255 * hash(a, b, s.id + 71);
    }
    this.place(t);
    return t;
  }

  private place(t: Tile): void {
    const s = t.surface, { iAt, iRect, iLook, iTint, iPlace } = this.attrs;
    const u0 = s.u0 + t.tu * TILE, v0 = s.v0 + t.tv * TILE;
    this.point(s, u0, v0, s.proud ?? 0.017, _p);
    iAt.setXYZW(t.slot, _p.x, _p.y, _p.z, (s.axis === 'x' ? 0 : s.axis === 'y' ? 1 : 2) * 2 + (s.sign > 0 ? 1 : 0));
    iRect.setXYZW(t.slot, 0, 0, Math.min(TILE, s.u1 - u0), Math.min(TILE, s.v1 - v0));
    iLook.setXYZW(t.slot, KINDS.indexOf(s.kind), BACKINGS.indexOf(s.backing), (s.thick ?? FacingTuning.thick[s.kind]) + Math.min(s.proud ?? 0.017, 0.02), t.slot);
    const low = s.low && s.lowTo !== undefined && v0 + TILE / 2 < s.lowTo ? s.low : s.tint;
    iTint.setXYZ(t.slot, low[0], low[1], low[2]);
    iPlace.setXY(t.slot, u0, v0);
    this.flushSlots();
  }

  private flushSlots(): void {
    let top = 0;
    for (const t of this.tiles.values()) top = Math.max(top, t.slot + 1);
    this.geometry.instanceCount = top;
    this.root.visible = top > 0;
    for (const a of Object.values(this.attrs)) a.needsUpdate = true;
  }

  private release(t: Tile): void {
    this.tiles.delete(t.key);
    this.changed.delete(t);
    t.key = -1;
    this.free.push(t.slot);
    // A slot waiting for its next tile draws an empty rectangle.
    this.attrs.iRect.setXYZW(t.slot, 0, 0, 0, 0);
    this.stats.tiles = this.tiles.size;
    this.flushSlots();
  }

  private texel(slot: number, x: number, y: number): number {
    const row = Math.floor(slot / COLS) * APRON + y + 1;
    this.rowLo = Math.min(this.rowLo, row);
    this.rowHi = Math.max(this.rowHi, row);
    return (row * WIDTH + (slot % COLS) * APRON + x + 1) * 4;
  }

  private set(t: Tile, i: number, value: number): void {
    const v = Math.floor(value);
    if (v === OFF && t.cells[i] !== OFF) { t.off++; if (this.tracking) this.changed.add(t); }
    t.cells[i] = v;
    const x = i % N, y = Math.floor(i / N);
    this.draw(this.texel(t.slot, x, y) + 2, v);
    if (x > 0 && y > 0 && x < N - 1 && y < N - 1) return;
    // The neighbours' borders carry this cell too.
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue;
      const nx = x - dx * N, ny = y - dy * N;
      if (nx < -1 || ny < -1 || nx > N || ny > N || t.tu + dx < 0 || t.tv + dy < 0) continue;
      const other = this.tiles.get(this.key(t.surface, t.tu + dx, t.tv + dy));
      if (other) this.draw(this.texel(other.slot, nx, ny) + 2, v);
    }
  }

  private draw(o: number, v: number): void {
    this.noting?.push(o, this.data[o]!, v);
    this.data[o] = v;
  }

  /** Draws the face as it was before `wear` (`whole`) or as it is. The cells themselves do not change. */
  show(wear: CellWear, whole: boolean): void {
    if (!wear.length) return;
    // A cell can be written twice in one hit: backwards to undo, forwards to do again.
    let lo = HEIGHT, hi = -1;
    for (let k = 0; k < wear.length; k += 3) {
      const i = whole ? wear.length - 3 - k : k, o = wear[i]!, row = Math.floor(o / (WIDTH * 4));
      this.data[o] = wear[i + (whole ? 1 : 2)]!;
      lo = Math.min(lo, row);
      hi = Math.max(hi, row);
    }
    // Beside the rows this frame's hits are still waiting to send, not instead of them.
    for (let row = lo; row <= hi; row++) this.texture.addUpdateRange(row * WIDTH * 4, WIDTH * 4);
    this.texture.needsUpdate = true;
  }

  /** Once a frame, after the hits. */
  update(): void {
    if (this.rowHi < this.rowLo) return;
    this.texture.clearUpdateRanges();
    // three uploads a range as one row.
    for (let row = this.rowLo; row <= this.rowHi; row++) this.texture.addUpdateRange(row * WIDTH * 4, WIDTH * 4);
    this.texture.needsUpdate = true;
    this.rowLo = HEIGHT;
    this.rowHi = -1;
  }

  reset(): void {
    for (const t of [...this.tiles.values()]) this.release(t);
    for (const s of this.surfaces) s.gone.length = 0;
    this.changed.clear();
    Object.assign(this.stats, { hits: 0, off: 0, tiles: 0, healed: 0 });
  }

  dispose(): void {
    this.texture.dispose();
    this.geometry.dispose();
    (this.root.material as THREE.Material).dispose();
  }

  // ---- co-op ---------------------------------------------------------------------------------------------------

  /** Up to `most` tiles that lost cells since the last call, each as [tile, its missing cells in hex]. */
  drain(most: number): [number, string][] {
    const out: [number, string][] = [];
    for (const t of this.changed) {
      if (out.length >= most) break;
      this.changed.delete(t);
      out.push([t.key, pack(t.cells)]);
    }
    return out;
  }

  /** Host: every damaged tile, for a guest who arrives late. */
  state(): [number, string][] {
    return [...this.tiles.values()].filter(t => t.off).map(t => [t.key, pack(t.cells)]);
  }

  /**
   * Another game's cells, on top of what is off here. `exact` (the host's whole state) also heals what the host has whole. On the host
   * these go out again to every guest (`pass`).
   */
  adopt(rows: readonly (readonly [number, string])[], exact: boolean, pass = false): void {
    const tracking = this.tracking;
    this.tracking = pass;
    if (exact) {
      const keep = new Set(rows.map(r => r[0]));
      for (const t of [...this.tiles.values()]) if (!keep.has(t.key)) this.release(t);
    }
    for (const [key, mask] of rows) {
      const tv = key % KEY_V, tu = Math.floor(key / KEY_V) % KEY_U, s = this.surfaces[Math.floor(key / KEY_V / KEY_U)];
      const t = s && /^[0-9a-f]{57}$/.test(mask) ? this.tile(s, tu, tv) : null;
      if (!t) continue;
      t.touched = ++this.clock;
      let thrown = 0;
      for (let i = 0; i < N * N; i++) {
        const off = (parseInt(mask[i >> 2]!, 16) >> (i & 3)) & 1, was = t.cells[i]!;
        if (was === GONE) continue;
        if (off && was !== OFF) {
          this.set(t, i, OFF);
          if (!exact && thrown++ < FacingTuning.pieces) this.shed(s!, s!.u0 + (tu * N + (i % N) + 0.5) * FacingTuning.cell, s!.v0 + (tv * N + Math.floor(i / N) + 0.5) * FacingTuning.cell, 0.1);
        } else if (exact && !off && was === OFF) { this.set(t, i, 0); t.off--; }
      }
    }
    this.tracking = tracking;
  }
}

function pack(cells: Uint8Array): string {
  let out = '';
  for (let i = 0; i < N * N; i += 4) {
    let n = 0;
    for (let j = 0; j < 4; j++) if (cells[i + j] === OFF) n |= 1 << j;
    out += n.toString(16);
  }
  return out;
}

// -------------------------------------------------------------------------------------------------
// The look
// -------------------------------------------------------------------------------------------------

const VERT_PARS = /* glsl */`
attribute vec4 iAt; attribute vec4 iRect; attribute vec4 iLook; attribute vec3 iTint; attribute vec2 iPlace;
varying vec2 fUv; varying vec3 fEye; flat varying vec4 fLook; flat varying vec3 fTint; flat varying vec2 fPlace; flat varying vec3 fU, fV, fN;
`;

const FRAG_PARS = /* glsl */`
uniform sampler2D fCells;
varying vec2 fUv; varying vec3 fEye; flat varying vec4 fLook; flat varying vec3 fTint; flat varying vec2 fPlace; flat varying vec3 fU, fV, fN;
float fRough; vec3 fBump;
float fHash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float fNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(fHash(i), fHash(i + vec2(1, 0)), f.x), mix(fHash(i + vec2(0, 1)), fHash(i + vec2(1, 1)), f.x), f.y);
}
/** x: this cell's damage, y: distance to its border, z: how open it is round here, w: the cell's own number. */
vec4 fCell(vec2 p) {
  vec2 w = p + fPlace;
  p += (vec2(fNoise(w * 38.0), fNoise(w * 38.0 + 57.0)) - 0.5) * 0.03 + (vec2(fNoise(w * 120.0), fNoise(w * 120.0 + 31.0)) - 0.5) * 0.011;
  p = clamp(p / ${FacingTuning.cell.toFixed(3)}, vec2(-0.99), vec2(${N}.99));
  vec2 c = floor(p);
  ivec2 base = ivec2(int(mod(fLook.w, ${COLS}.0)), int(fLook.w / ${COLS}.0)) * ${APRON};
  float d1 = 9.0, d2 = 9.0, open = 0.0, sum = 0.0; vec4 best = vec4(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = c + vec2(x, y);
    if (g.x < -1.0 || g.y < -1.0 || g.x > ${N}.0 || g.y > ${N}.0) continue;
    vec4 s = texelFetch(fCells, base + ivec2(g) + 1, 0);
    float d = length(g + s.xy - p), k = exp(-d * d * 2.2);
    open += k * step(0.999, s.z); sum += k;
    if (d < d1) { d2 = d1; d1 = d; best = s; } else if (d < d2) d2 = d;
  }
  return vec4(best.z, d2 - d1, open / max(sum, 0.001), best.w);
}
bool fOff(vec4 c) { return c.x > 0.999; }
`;

/** Runs where three would tint the surface: works out what is seen through the hole and keeps only that. */
const FRAG_COLOR = /* glsl */`
{
  vec4 here = fCell(fUv);
  if (here.x > 0.994 && here.x < 0.999) discard;
  fRough = 0.94; fBump = vec3(0.0, 0.0, 1.0);
  vec3 core = fLook.x < 0.5 ? vec3(0.66, 0.6, 0.5) : fLook.x < 1.5 ? vec3(0.5, 0.3, 0.2) : fLook.x < 2.5 ? vec3(0.6, 0.57, 0.52) : fLook.x < 3.5 ? vec3(0.76, 0.73, 0.66) : vec3(0.55, 0.54, 0.5);
  vec3 col;
  if (!fOff(here)) {
    // Hairlines run between cells that are about to go. Too far off to draw, they are left out.
    float px = max(fwidth(fUv.x), fwidth(fUv.y));
    if (here.x < 0.24 || here.y > 0.05 + here.x * 0.06 || px > 0.006) discard;
    col = mix(fTint, core, 0.3) * 0.16;
  } else {
    vec3 eye = normalize(fEye);
    vec2 slide = eye.xy / max(-eye.z, 0.22);
    float thick = fLook.z, depth = thick; bool edge = false; vec4 cell = here;
    for (int i = 1; i <= 6; i++) {
      float d = thick * float(i) / 6.0;
      cell = fCell(fUv + slide * d);
      if (!fOff(cell)) { depth = d; edge = true; break; }
    }
    vec2 q = fUv + slide * depth, w = q + fPlace;
    float grit = fNoise(w * 210.0), lump = fNoise(w * 46.0), broad = fNoise(w * 9.0);
    if (edge) {
      // The broken edge: pale and fresh, layered, darker the deeper.
      float k = depth / thick;
      col = core * (0.82 + 0.3 * grit) * mix(0.95, 0.4, k);
      if (k < 0.2) col = mix(fTint, col, 0.45);
      fBump = normalize(vec3(-slide * 1.4, 1.0));
    } else {
      float open = smoothstep(0.42, 0.95, cell.z), shade = mix(0.36, 1.0, open);
      float gx = fNoise((w + vec2(0.004, 0.0)) * 46.0) - lump, gy = fNoise((w + vec2(0.0, 0.004)) * 46.0) - lump;
      fBump = normalize(vec3(-gx * 2.6, -gy * 2.6, 1.0));
      if (fLook.y < 0.5) {
        // Rough concrete, adhesive left on it in combed ridges.
        col = vec3(0.17, 0.165, 0.158) * (0.66 + 0.34 * grit + 0.4 * lump);
        float dab = smoothstep(0.52, 0.6, fNoise(w * 5.5 + 11.0));
        float comb = 0.5 + 0.5 * sin((w.x * 0.35 + w.y) * 420.0 + broad * 9.0);
        col = mix(col, core * (0.34 + 0.16 * comb), dab * 0.6);
        col = mix(col, vec3(0.13, 0.12, 0.115), smoothstep(0.7, 0.82, lump) * 0.6);
      } else if (fLook.y < 1.5) {
        // Block, laid in running bond.
        vec2 b = w / vec2(0.4, 0.2); b.x += 0.5 * mod(floor(b.y), 2.0);
        vec2 f = abs(fract(b) - 0.5), m = (0.5 - f) * vec2(0.4, 0.2);
        float joint = 1.0 - smoothstep(0.004, 0.009, min(m.x, m.y) + (grit - 0.5) * 0.003);
        col = vec3(0.2, 0.19, 0.176) * (0.8 + 0.25 * fHash(floor(b))) * (0.6 + 0.45 * grit + 0.25 * lump);
        col = mix(col, vec3(0.36, 0.345, 0.32) * (0.55 + 0.4 * grit), joint);
        if (fNoise(w * 7.0) > 0.66) col = mix(col, core * 0.8, 0.5);
      } else if (fLook.y < 2.5) {
        // Steel studs every 0.6 m; the back of the far board or a batt of mineral wool between them.
        float bay = floor(w.x / 0.6 + 0.5), s = w.x - bay * 0.6;
        float far = thick + 0.09, side = slide.x * (far - thick);
        if (abs(s) < 0.026) {
          col = vec3(0.4, 0.42, 0.44) * (0.75 + 0.2 * step(0.018, abs(s)) + 0.15 * grit);
          col *= mix(1.0, 0.35, step(length(vec2(s, mod(w.y, 0.3) - 0.15)), 0.011));
          fRough = 0.5; fBump = vec3(0.0, 0.0, 1.0);
        } else if (abs(s) > 0.026 && abs(s + side) < 0.026 || s * (s + side) < 0.0) {
          col = vec3(0.17, 0.175, 0.185); fRough = 0.6; fBump = vec3(sign(s), 0.0, 0.25); shade *= 0.8;
        } else {
          vec2 z = w + slide * (far - thick);
          float wool = fNoise(z * vec2(26.0, 90.0)) * 0.6 + fNoise(z * 150.0) * 0.4;
          bool batt = fHash(vec2(floor(z.x / 0.6 + 0.5) + step(0.0, s) * 0.37, floor(fPlace.y / 4.4))) > 0.45;
          col = batt ? vec3(0.42, 0.33, 0.17) * (0.45 + 0.8 * wool) : vec3(0.24, 0.205, 0.165) * (0.8 + 0.2 * grit);
          shade *= batt ? 0.8 : 0.42;
        }
      } else {
        // The void over a ceiling tile: dark, with the slab far above.
        col = vec3(0.05, 0.052, 0.056) * (0.6 + 0.8 * fNoise((w + slide * 0.5) * 3.0));
        shade = 1.0;
      }
      // A skin of undercoat still clings along the edge.
      float skin = smoothstep(0.5, 0.4, cell.z + (lump - 0.5) * 0.3) * 0.85;
      if (fLook.y < 2.5) { col = mix(col, core * (0.6 + 0.2 * grit), skin); shade = mix(shade, 0.85, skin); }
      col *= shade;
    }
  }
  diffuseColor.rgb = col;
}
`;

function facingMaterial(cells: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.94, metalness: 0, side: THREE.DoubleSide });
  m.name = 'facing';
  m.defines!.OP_WORLD = ''; // scenery: the walls' least light, not the people's
  m.onBeforeCompile = shader => {
    shader.uniforms.fCells = { value: cells };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', /* glsl */`
        float fAxis = floor(iAt.w * 0.5), fSign = mod(iAt.w, 2.0) * 2.0 - 1.0;
        fN = fAxis < 0.5 ? vec3(fSign, 0, 0) : fAxis < 1.5 ? vec3(0, fSign, 0) : vec3(0, 0, fSign);
        fU = fAxis < 0.5 ? vec3(0, 0, 1) : vec3(1, 0, 0);
        fV = fAxis > 0.5 && fAxis < 1.5 ? vec3(0, 0, 1) : vec3(0, 1, 0);
        vec3 objectNormal = fN;`)
      .replace('#include <begin_vertex>', /* glsl */`
        fUv = mix(iRect.xy, iRect.zw, position.xy);
        vec3 transformed = iAt.xyz + fU * fUv.x + fV * fUv.y;
        vec3 fRay = transformed - cameraPosition;
        fEye = vec3(dot(fRay, fU), dot(fRay, fV), dot(fRay, fN));
        fLook = iLook; fTint = iTint; fPlace = iPlace;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = fRough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(fU * fBump.x + fV * fBump.y + fN * fBump.z, 0.0)).xyz);');
  };
  return m;
}
