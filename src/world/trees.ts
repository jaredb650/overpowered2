/**
 * The Office's street trees, which come apart (docs/notes/world.md, "Trees").
 *
 * A tree is written once with a bone for its trunk and one for each bough (`FurnitureSet.bone`), so until something touches one it
 * is part of the map's still geometry. A hit wakes them all. From then on: sprays shrink to their stalk and go (their vertices are
 * moved), boughs drop on their bones, and the trunk swings over the cut like a pendulum, looking ahead of itself for what it
 * lands on. No bodies in the physics: a tree at rest is one box, and the stump another.
 *
 * Co-op: the host decides what breaks and sends each tree it changed as one row of integers (`state`). A guest thins its own
 * crowns at once and runs the same fall from the row.
 */
import type RAPIER from '@dimforge/rapier3d-compat';
import * as THREE from 'three';
import type { WaterField } from './water';
import { CG, type Ctx, type LoopHandle } from '../core/contracts';
import type { EnemyInstance } from '../core/gameplay';
import { groups } from '../physics/Physics';
import type { Debris } from './debris';
import { classifyDamageSource, type DamageClass } from './destructionMaterials';
import type { Furniture } from './furniture';
import { Geo, type Mat } from './kit/geo';
import type { NavGraph } from './nav';
import type { PropLink } from './breakables';

export interface TreeSpec {
  x: number;
  z: number;
  height: number;
  /** Its leaves in the air, linear. */
  tint: readonly [number, number, number];
  collider: RAPIER.Collider;
  trunk: number;
  /** Bone, where it grows from the trunk and where its leaves are, in the map's frame. */
  boughs: { bone: number; at: THREE.Vector3; tip: THREE.Vector3 }[];
}

export const SPRAYS = 22;
/** How much of the wood's colour a full burn takes: at 0.9 it was still brown in the sun. */
const CHAR = 0.97;
export const TreeTuning = {
  spray: 32,
  /** Metres either side of a round in which sprays feel it. */
  brush: 0.95,
  bough: 170,
  trunk: 1400,
  /** What a point of damage is worth against the trunk. */
  worth: {
    small_arms: 0.4, full_power: 3.2, shotgun: 0.35, heavy_mg: 3.2, autocannon: 9, fire: 0.3, melee_light: 0.4, melee_breach: 1, light_explosive: 11, heavy_explosive: 20,
    armor_ordnance: 40, siege_ordnance: 60, nuke: 100, ram_light: 6, ram_medium: 20, ram_heavy: 100,
  } satisfies Record<DamageClass, number>,
  /** 3g / 2L of a trunk on its hinge. */
  topple: 2.9,
  crush: 260, crushPlayer: 45, brushEnemy: 60, brushPlayer: 12,
  ignite: 0.85, burn: 9,
  gouges: 96,
};

const DOWN = new THREE.Vector3(0, -1, 0), UP = new THREE.Vector3(0, 1, 0);
const FREE = groups(CG.World, 0xffff);
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _c = new THREE.Vector3(), _d = new THREE.Vector3(), _p = new THREE.Vector3(), _o = new THREE.Vector3(), _r = new THREE.Vector3();
const _axis = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4(), _one = new THREE.Vector3(1, 1, 1);
const _colour = new THREE.Color();
const chance = (a: number, b: number): number => { const n = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return n - Math.floor(n); };

const toughness = (tree: number, spray: number): number => TreeTuning.spray * (0.4 + 1.4 * chance(tree + 0.5, spray));

/** Middle of the trunk at a height, in the map's frame, and its half thickness. */
export function trunkAt(s: { x: number; z: number; height: number }, y: number, out: THREE.Vector3): number {
  if (y < 2.42) {
    out.set(s.x + 0.0245 * y, y, s.z);
    return 0.195 - 0.0245 * y;
  }
  const k = Math.min(1, (y - 2.42) / (s.height - 2.87));
  out.set(s.x + 0.06 - 0.32 * k, y, s.z + 0.12 * k);
  return 0.145 - 0.1 * k;
}

interface Bough {
  bone: number; at: THREE.Vector3; tip: THREE.Vector3;
  hp: number;
  /** 0 on the tree, 1 in the air, 2 down. */
  state: 0 | 1 | 2;
  /** Where its foot is and how it is turned. */
  p: THREE.Vector3; q: THREE.Quaternion;
  from: THREE.Vector3; drift: THREE.Vector3; qa: THREE.Quaternion; qb: THREE.Quaternion; since: number; floor: number;
}

interface Tree {
  id: number; spec: TreeSpec; boughs: Bough[];
  hp: number; heat: number; touched: boolean; dirty: boolean;
  spray: Float32Array; size: Uint8Array;
  /** Middle of each spray as written. */
  mid: Float32Array;
  q: THREE.Quaternion; p: THREE.Vector3;
  phase: 'up' | 'falling' | 'down';
  yaw: number; cut: number; lean: number; speed: number; slip: number;
  /** What it came down on: how far up the trunk, and how high that lies. */
  bear: number; bed: number;
  struck: Set<number>; hurt: Set<number>; stood: number;
  collider: RAPIER.Collider | null; stump: RAPIER.Collider | null;
  nav: [number, number, number, number, number] | null;
  burning: number; char: number; blacked: Uint8Array; loop: LoopHandle | null;
  owner: string | null; bursts: number;
  /** Its geometry as written, kept from the first change. */
  was: { attribute: THREE.BufferAttribute; from: number; data: Float32Array | Uint8Array }[] | null;
}

/** What a tree asks of the props around it. */
export interface TreeHost {
  isProp(c: RAPIER.Collider | null): boolean;
  blast(center: THREE.Vector3, radius: number, amount: number, source: string): void;
  shatterGlassInRadius(center: THREE.Vector3, radius: number, source: string): number;
}

function mesh(geo: Geo, material: (m: Mat) => THREE.Material, count: number, name: string): THREE.InstancedMesh {
  const from = geo.finish(material).children[0] as THREE.Mesh;
  const out = new THREE.InstancedMesh(from.geometry, from.material, count);
  out.name = name;
  out.count = 0;
  out.visible = out.matrixAutoUpdate = out.frustumCulled = false;
  out.castShadow = out.receiveShadow = true;
  out.userData.staticShadow = true;
  for (let i = 0; i < count; i++) out.setColorAt(i, _colour.setRGB(1, 1, 1));
  return out;
}

export class Trees {
  readonly root = new THREE.Group();
  readonly trees: Tree[] = [];
  readonly stats = { leaves: 0, boughs: 0, snapped: 0, burnt: 0 };
  net: PropLink | null = null;
  private readonly byCollider = new Map<number, Tree>();
  private readonly gouges: { tree: Tree; at: THREE.Matrix4; below: boolean }[] = [];
  private gouge = 0;
  private marks: THREE.InstancedMesh | null = null;
  private stumps: THREE.InstancedMesh | null = null;
  private readonly sweeps: { at: THREE.Vector3; r: number; max: number; speed: number; done: Set<number> }[] = [];
  private readonly near: EnemyInstance[] = [];
  private nav: NavGraph | null = null;
  private time = 0;
  private shadowAt = 0;
  private stale = false;
  private nextTell = 0;
  private nextRustle = 0;

  constructor(private readonly ctx: Ctx, specs: readonly TreeSpec[], private readonly parts: Furniture, private readonly debris: Debris,
    private readonly host: TreeHost, private readonly material: (m: Mat) => THREE.Material) {
    this.root.name = 'trees';
    this.root.matrixAutoUpdate = false;
    specs.forEach((spec, id) => {
      const tree: Tree = {
        id, spec, hp: 0, heat: 0, touched: false, dirty: false,
        spray: new Float32Array(spec.boughs.length * SPRAYS), size: new Uint8Array(spec.boughs.length * SPRAYS), mid: new Float32Array(spec.boughs.length * SPRAYS * 3),
        boughs: spec.boughs.map(b => ({
          ...b, hp: 0, state: 0, p: b.at.clone(), q: new THREE.Quaternion(), from: new THREE.Vector3(), drift: new THREE.Vector3(),
          qa: new THREE.Quaternion(), qb: new THREE.Quaternion(), since: 0, floor: 0,
        })),
        q: new THREE.Quaternion(), p: new THREE.Vector3(), phase: 'up', yaw: 0, cut: 0, lean: 0, speed: 0, slip: 0, bear: 0, bed: -1, struck: new Set(), hurt: new Set(), stood: 0,
        collider: null, stump: null, nav: null, burning: -1, char: 0, blacked: new Uint8Array(spec.boughs.length * SPRAYS), loop: null, owner: null, bursts: 0, was: null,
      };
      this.fresh(tree);
      this.trees.push(tree);
      this.byCollider.set(spec.collider.handle, tree);
    });
  }

  attach(nav: NavGraph | null): void { this.nav = nav; }

  owns(c: RAPIER.Collider | null): boolean { return !!c && this.byCollider.has(c.handle); }

  private fresh(t: Tree): void {
    t.hp = TreeTuning.trunk;
    // Some hold on longer than others, so a crown thins and never goes all at once.
    for (let i = 0; i < t.spray.length; i++) t.spray[i] = toughness(t.id, i);
    t.size.fill(2);
    t.blacked.fill(0);
    t.heat = t.char = t.lean = t.speed = t.slip = t.stood = 0;
    t.burning = t.bed = -1;
    t.phase = 'up';
    t.touched = false;
    t.q.identity();
    t.p.set(0, 0, 0);
    t.struck.clear();
    t.hurt.clear();
    t.owner = null;
    for (const b of t.boughs) { b.hp = TreeTuning.bough; b.state = 0; b.p.copy(b.at); b.q.identity(); }
  }

  // ---- geometry ------------------------------------------------------------------------------------------------

  /** Before a tree's first change: its vertices are kept, and all the trees go on their bones. */
  private wake(t: Tree): boolean {
    if (t.touched) return true;
    const spans = this.parts.spans;
    if (!spans[t.spec.trunk]?.length) return false;
    t.touched = true;
    if (!t.was) {
      t.was = [];
      for (const bone of [t.spec.trunk, ...t.boughs.map(b => b.bone)]) for (const s of spans[bone]!) {
        const p = s.geometry.getAttribute('position') as THREE.BufferAttribute, c = s.geometry.getAttribute('color') as THREE.BufferAttribute;
        const n = s.geometry.getAttribute('normal') as THREE.BufferAttribute;
        if (s.mat !== 'foliage') t.was.push({ attribute: n, from: s.from * 3, data: (n.array as Float32Array).slice(s.from * 3, s.to * 3) });
        t.was.push({ attribute: p, from: s.from * 3, data: (p.array as Float32Array).slice(s.from * 3, s.to * 3) },
          { attribute: c, from: s.from * 4, data: (c.array as Uint8Array).slice(s.from * 4, s.to * 4) });
      }
      t.boughs.forEach((b, i) => {
        const s = spans[b.bone]!.find(o => o.mat === 'foliage')!, p = s.geometry.getAttribute('position').array;
        for (let j = 0; j < SPRAYS; j++) for (let a = 0; a < 3; a++) {
          let sum = 0;
          for (let v = 0; v < 8; v++) sum += p[(s.from + j * 8 + v) * 3 + a]!;
          t.mid[(i * SPRAYS + j) * 3 + a] = sum / 8;
        }
      });
    }
    this.parts.wakeTrees();
    this.stale = true;
    return true;
  }

  private leafSpan(t: Tree, i: number) {
    return this.parts.spans[t.boughs[Math.floor(i / SPRAYS)]!.bone]!.find(s => s.mat === 'foliage')!;
  }

  /** Spray `i` at 2 whole, 1 thinned, 0 gone. */
  private shrink(t: Tree, i: number, size: number): void {
    if (t.size[i]! <= size) return;
    t.size[i] = size;
    if (!size) this.stats.leaves++;
    const s = this.leafSpan(t, i), at = s.geometry.getAttribute('position') as THREE.BufferAttribute, p = at.array as Float32Array;
    const from = (s.from + (i % SPRAYS) * 8) * 3, k = size ? 0.62 : 0;
    // The second corner of a spray is its stalk.
    for (let v = 0; v < 24; v++) p[from + v] = p[from + 3 + v % 3]! + (p[from + v]! - p[from + 3 + v % 3]!) * k;
    at.addUpdateRange(from, 24);
    at.needsUpdate = true;
    t.dirty = this.stale = true;
  }

  private tone(s: { geometry: THREE.BufferGeometry; from: number; to: number }, from: number, to: number, k: number): void {
    const c = s.geometry.getAttribute('color') as THREE.BufferAttribute, d = c.array as Uint8Array;
    for (let v = from; v < to; v++) for (let a = 0; a < 3; a++) d[v * 4 + a] = Math.round(d[v * 4 + a]! * k);
    c.addUpdateRange(from * 4, (to - from) * 4);
    c.needsUpdate = true;
  }

  /** The wood, as black as `char` (0 to 1). */
  private blacken(t: Tree, char: number): void {
    if (char <= t.char + 0.05 && !(char >= 1 && t.char < 1)) return;
    const k = (1 - CHAR * char) / (1 - CHAR * t.char);
    t.char = char;
    t.dirty = true;
    for (const bone of [t.spec.trunk, ...t.boughs.map(b => b.bone)]) for (const s of this.parts.spans[bone]!) if (s.mat !== 'foliage') {
      this.tone(s, s.from, s.to, k);
      if (char < 1) continue;
      // Turned from the sun: its glint on the wood is stronger than any colour under it, and black wood came out grey.
      const n = s.geometry.getAttribute('normal') as THREE.BufferAttribute;
      for (let v = s.from; v < s.to; v++) n.setXYZ(v, 0, -1, 0);
      n.addUpdateRange(s.from * 3, (s.to - s.from) * 3);
      n.needsUpdate = true;
    }
    if (t.phase !== 'up') this.stumpColour(t);
  }

  private stumpColour(t: Tree): void {
    if (!this.stumps) return;
    this.stumps.setColorAt(t.id, _colour.setScalar(1 - CHAR * t.char));
    this.stumps.instanceColor!.needsUpdate = true;
  }

  /** Everything of the trunk below the cut is drawn up to it, torn and pale. */
  private tear(t: Tree): void {
    const s = this.parts.spans[t.spec.trunk]![0]!, at = s.geometry.getAttribute('position') as THREE.BufferAttribute, p = at.array as Float32Array;
    const c = s.geometry.getAttribute('color') as THREE.BufferAttribute, d = c.array as Uint8Array;
    const r = trunkAt(t.spec, t.cut, _a) / 0.195, burnt = 1 - CHAR * t.char;
    // The lower trunk is written first: eight sides and a seam, foot and top in turn, then the foot's cap round its middle.
    for (let v = 0; v < 28; v++) {
      if (v < 18 && v % 2) continue;
      const o = (s.from + v) * 3, i = v < 18 ? v / 2 : v - 19;
      const jag = v === 18 ? -0.02 : (chance(t.id, i % 8) - 0.55) * 0.34;
      p[o] = _a.x + (p[o]! - t.spec.x) * r;
      p[o + 1] = t.cut + jag;
      p[o + 2] = _a.z + (p[o + 2]! - t.spec.z) * r;
      if (v >= 18) for (let a = 0; a < 3; a++) d[(s.from + v) * 4 + a] = [250, 190, 118][a]! * burnt;
    }
    at.addUpdateRange(s.from * 3, 28 * 3);
    c.addUpdateRange(s.from * 4, 28 * 4);
    at.needsUpdate = c.needsUpdate = true;
  }

  private stump(t: Tree): void {
    if (!this.stumps) {
      const g = new Geo();
      g.use('plywood').tint(0.46, 0.32, 0.24).cyl(0, 0, 0, 0, 1, 0, 0.195, 0.175, 8, false, false);
      g.tint(0.8, 0.55, 0.32).cyl(0, 0.9, 0, 0, 0.98, 0, 0.17, 0.165, 8, false, true);
      for (let i = 0; i < 16; i++) {
        const a = i * 0.41, r = i % 2 ? 0.15 : 0.07 + 0.05 * chance(i, 3), h = 0.12 + 0.3 * chance(i, 7);
        g.tint(1, 0.74 + 0.1 * chance(i, 1), 0.46).cyl(Math.cos(a * 1) * r, 0.86, Math.sin(a) * r, Math.cos(a) * (r + 0.02), 1 + h, Math.sin(a) * (r + 0.03), 0.036, 0.003, 4, false, false);
      }
      this.stumps = mesh(g, this.material, this.trees.length, 'trees:stumps');
      for (let i = 0; i < this.trees.length; i++) this.stumps.setMatrixAt(i, _m.makeScale(0, 0, 0));
      this.stumps.count = this.trees.length;
      this.root.add(this.stumps);
    }
    this.stumps.visible = true;
    this.stumps.setMatrixAt(t.id, _m.makeScale(1, t.cut, 1).setPosition(t.spec.x, 0, t.spec.z));
    this.stumps.instanceMatrix.needsUpdate = true;
    this.stumpColour(t);
  }

  /** Pale wood where a round went in. `at` and `out` as the trunk stands or lies now. */
  private scar(t: Tree, at: THREE.Vector3, damage: number): void {
    if (!this.wake(t)) return;
    if (!this.marks) {
      const g = new Geo();
      // A torn lens, longer along the grain, with its lips proud of the bark.
      const rim = 9;
      for (let i = 0; i < rim; i++) {
        const a = (i / rim) * Math.PI * 2, b = ((i + 1) / rim) * Math.PI * 2;
        const at = (n: number, th: number): [number, number, number] => { const k = 0.75 + 0.5 * chance(n % rim, 11); return [Math.cos(th) * 0.5 * k, Math.sin(th) * k, 0.012]; };
        g.use('plywood').tint(1, 0.78, 0.5).tri(0, 0, 0.002, ...at(i, a), ...at(i + 1, b));
      }
      this.marks = mesh(g, this.material, TreeTuning.gouges, 'trees:scars');
      this.marks.castShadow = false;
      this.root.add(this.marks);
    }
    // Into the frame the tree was written in.
    _a.copy(at).sub(t.p).applyQuaternion(_q.copy(t.q).invert());
    const below = t.phase !== 'up' && at.y < t.cut && Math.hypot(at.x - t.spec.x, at.z - t.spec.z) < 0.4;
    if (below) _a.copy(at);
    const r = trunkAt(t.spec, _a.y, _b);
    _c.subVectors(_a, _b).setY(0).normalize();
    if (_c.lengthSq() < 0.5) return;
    _b.addScaledVector(_c, r * 0.97 + 0.004);
    _q.setFromUnitVectors(_a.set(0, 0, 1), _c);
    const size = Math.min(0.09, 0.028 + damage * 0.0005);
    const g = { tree: t, at: new THREE.Matrix4().compose(_b, _q, _a.set(size * 0.9, size * 1.7, 1)), below };
    this.gouges[this.gouge] = g;
    this.markAt(this.gouge);
    this.gouge = (this.gouge + 1) % TreeTuning.gouges;
    this.marks.count = this.gouges.length;
    this.marks.visible = true;
  }

  private markAt(i: number): void {
    const { tree: t, at, below } = this.gouges[i]!;
    this.marks!.setMatrixAt(i, below ? at : _m.compose(t.p, t.q, _one).multiply(at));
    this.marks!.instanceMatrix.needsUpdate = true;
  }

  // ---- hits ----------------------------------------------------------------------------------------------------

  /** A round, a blade or a flame on a trunk. True if it was one. */
  hit(collider: RAPIER.Collider | null, amount: number, source: string, at?: THREE.Vector3): boolean {
    const t = collider ? this.byCollider.get(collider.handle) : undefined;
    if (!t) return false;
    const from = this.ctx.player?.position instanceof THREE.Vector3 ? this.ctx.player.position : undefined;
    if (this.net?.guest) this.net.hit('t', t.id, amount, source, at);
    this.strike(t, amount, source, from, at);
    return true;
  }

  hitById(id: number, amount: number, source: string, from: THREE.Vector3, at?: THREE.Vector3): void {
    const t = this.trees[id];
    if (t) this.strike(t, amount, source, from, at);
  }

  private strike(t: Tree, amount: number, source: string, from?: THREE.Vector3, at?: THREE.Vector3): void {
    if (amount <= 0) return;
    const type = classifyDamageSource(source), { fx, audio } = this.ctx;
    const point = _p.copy(at ?? _d.set(t.spec.x, 1.2, t.spec.z));
    if (type === 'fire') return this.warm(t, amount * 0.03);
    if (from) _d.subVectors(from, point).setY(0).normalize(); else _d.set(0, 0, 1);
    fx.impact(point, _d, 'wood', Math.min(1.8, 0.7 + amount * 0.008));
    if (type.startsWith('melee')) this.scar(t, point, amount);
    if (this.time >= this.nextRustle) {
      this.nextRustle = this.time + 0.06;
      audio.play('wood_crunch', { position: point, pitch: 1.5, volume: 0.35, pitchJitter: 0.2 });
    }
    if (this.net?.guest) return;
    t.hp -= amount * TreeTuning.worth[type];
    if (t.hp <= 0 && t.phase === 'up') this.snap(t, Math.atan2(-_d.z, -_d.x) + (chance(t.id, t.hp) - 0.5) * 0.5, point.y, Math.min(0.9, 0.2 + amount * 0.002));
  }

  /** A round flew from `from` to `to`. Every screen thins its own crowns; the host's word on them follows. */
  rustle(from: THREE.Vector3, to: THREE.Vector3, damage: number, source: string): void {
    if (!(damage > 0)) return;
    const dir = _d.subVectors(to, from), length = dir.length();
    if (length < 0.01) return;
    dir.multiplyScalar(1 / length);
    this.parts.rustle(from, dir, length, damage);
    for (const t of this.trees) {
      // The crown's middle, wherever the tree is now.
      _a.set(t.spec.x, t.spec.height - 0.6, t.spec.z).applyQuaternion(t.q).add(t.p);
      const along = THREE.MathUtils.clamp(_b.subVectors(_a, from).dot(dir), 0, length);
      const past = _b.copy(from).addScaledVector(dir, along).distanceTo(_a);
      if (past < 4) this.comb(t, from, dir, length, damage);
      // The round ended in the wood.
      if (this.net || classifyDamageSource(source) !== 'fire') {
        _b.copy(to).sub(t.p).applyQuaternion(_q.copy(t.q).invert());
        const stood = t.phase !== 'up' && to.y < t.cut;
        if (stood) _b.copy(to);
        if (_b.y < 0.1 || _b.y > t.spec.height - 0.5) continue;
        const r = trunkAt(t.spec, _b.y, _c);
        if (Math.hypot(_b.x - _c.x, _b.z - _c.z) < r + 0.09) this.scar(t, _c.copy(to), damage);
      }
    }
  }

  /** What a round through a crown does to it. */
  private comb(t: Tree, from: THREE.Vector3, dir: THREE.Vector3, length: number, damage: number): void {
    const { brush } = TreeTuning, hard = Math.min(damage, 130);
    let n = 0;
    if (!this.wake(t)) return;
    _r.set(0, 0, 0);
    for (let i = 0; i < t.boughs.length; i++) {
      const b = t.boughs[i]!;
      if (b.state === 1) continue;
      // The round in the frame the bough was written in.
      _q.copy(b.q).invert();
      const o = _o.copy(from).sub(b.p).applyQuaternion(_q).add(b.at), d = _c.copy(dir).applyQuaternion(_q);
      const near = _a.subVectors(b.tip, o).dot(d);
      if (_a.copy(o).addScaledVector(d, THREE.MathUtils.clamp(near, 0, length)).distanceTo(b.tip) > 3) continue;
      for (let j = i * SPRAYS; j < (i + 1) * SPRAYS; j++) {
        if (!t.size[j]) continue;
        const x = t.mid[j * 3]! - o.x, y = t.mid[j * 3 + 1]! - o.y, z = t.mid[j * 3 + 2]! - o.z, k = THREE.MathUtils.clamp(x * d.x + y * d.y + z * d.z, 0, length);
        const off = Math.hypot(x - d.x * k, y - d.y * k, z - d.z * k);
        if (off > brush) continue;
        n++;
        _r.addScaledVector(dir, k);
        t.spray[j] = t.spray[j]! - hard * (1 - off / brush);
        this.shrink(t, j, t.spray[j]! <= 0 ? 0 : t.spray[j]! < toughness(t.id, j) * 0.5 ? 1 : 2);
      }
      if (b.state || this.net?.guest) continue;
      const d2 = gap(o, d, length, b.at, b.tip);
      if (d2 > 0.13) continue;
      b.hp -= damage;
      if (b.hp <= 0) this.shed(t, b, dir);
    }
    if (!n) return;
    this.flutter(t, _r.multiplyScalar(1 / n).add(from), dir, Math.min(16, 5 + damage * 0.12), 0.45);
  }

  /** Leaves in the air. A tree under a minigun lets only so many bursts go a frame. */
  private flutter(t: Tree, at: THREE.Vector3, dir: THREE.Vector3, count: number, spread: number): void {
    if (t.bursts++ > 3) return;
    const k = t.char > 0.3 || t.burning >= 0 ? 0.12 : 1;
    this.ctx.fx.paper?.(at, _axis.copy(dir).multiplyScalar(1.7), Math.round(count), 'leaf', [t.spec.tint[0] * k, t.spec.tint[1] * k, t.spec.tint[2] * k], spread);
    if (this.time < this.nextRustle) return;
    this.nextRustle = this.time + 0.06;
    this.ctx.audio.play('gear_rustle', { position: at, pitch: 0.75, volume: 0.6, pitchJitter: 0.25 });
  }

  /** A bough comes off and drops. */
  private shed(t: Tree, b: Bough, push: THREE.Vector3, quiet = false): void {
    if (b.state || !this.wake(t)) return;
    b.state = 1;
    b.since = this.time;
    this.stats.boughs++;
    t.dirty = true;
    b.from.copy(b.p);
    b.qa.copy(b.q);
    // It ends flat: along the way it already points, with its foot on what is below it.
    const reach = _a.subVectors(b.tip, b.at).applyQuaternion(b.q), long = reach.length();
    const flat = _b.copy(reach).setY(0);
    if (flat.lengthSq() < 0.05) flat.copy(push).setY(0);
    flat.normalize().setY(0.14).normalize();
    b.qb.setFromUnitVectors(reach.multiplyScalar(1 / long), flat).multiply(b.q);
    b.drift.copy(push).setY(0).multiplyScalar(0.9);
    const hit = this.ctx.physics.raycast(_a.copy(b.from).add(b.drift), DOWN, 20, CG.World, c => !this.owns(c));
    b.floor = (hit ? hit.point.y : 0) + 0.12;
    if (quiet) return this.lay(t, b);
    this.ctx.fx.chips(b.p, 0xd9a868, 8);
    this.ctx.audio.play('wood_crunch', { position: b.p, pitch: 1.1, volume: 0.7, pitchJitter: 0.15 });
  }

  private lay(t: Tree, b: Bough): void {
    b.state = 2;
    b.q.copy(b.qb);
    b.p.copy(b.from).add(b.drift).setY(b.floor);
    this.poseBough(b);
    t.dirty = this.stale = true;
  }

  private poseBough(b: Bough): void {
    this.parts.poseBone(b.bone, _m.makeRotationFromQuaternion(b.q).setPosition(_a.copy(b.at).applyQuaternion(b.q).negate().add(b.p)));
  }

  /** A blast: leaves first and farthest, then boughs, then the trunk. */
  blast(center: THREE.Vector3, radius: number, amount: number, source: string, open: (at: THREE.Vector3) => boolean, wall: number): void {
    if (source === 'tree') return;
    const type = classifyDamageSource(source);
    for (const t of this.trees) {
      _a.set(t.spec.x, t.spec.height - 0.6, t.spec.z).applyQuaternion(t.q).add(t.p);
      const crown = _a.distanceTo(center), foot = Math.hypot(center.x - t.spec.x, center.z - t.spec.z, Math.max(0, center.y - 2.6, -center.y));
      if (Math.min(crown - 2.4, foot) > radius * 1.5) continue;
      const middle = _a.clone(), share = open(middle) ? 1 : wall;
      const away = new THREE.Vector3().subVectors(middle, center).normalize();
      const owner = this.net?.owner() ?? null;
      let lost = 0;
      if (crown - 2.4 < radius * 1.5 && this.wake(t)) for (const b of t.boughs) {
        if (b.state === 1) continue;
        _q.copy(b.q);
        for (let i = t.boughs.indexOf(b), j = i * SPRAYS; j < (i + 1) * SPRAYS; j++) {
          if (!t.size[j]) continue;
          const d = _c.fromArray(t.mid, j * 3).sub(b.at).applyQuaternion(_q).add(b.p).distanceTo(center) / (radius * 1.5);
          if (d >= 1) continue;
          t.spray[j] = t.spray[j]! - amount * share * (1 - d) * 0.5;
          this.shrink(t, j, t.spray[j]! <= 0 ? 0 : t.spray[j]! < toughness(t.id, j) * 0.5 ? 1 : 2);
          if (!t.size[j]) lost++;
        }
        if (b.state || this.net?.guest) continue;
        const d = _c.lerpVectors(b.at, b.tip, 0.6).sub(b.at).applyQuaternion(_q).add(b.p).distanceTo(center) / radius;
        if (d < 1) b.hp -= amount * share * (1 - d);
        if (b.hp <= 0) this.shed(t, b, away);
      }
      if (lost) for (let i = 0; i < 3; i++) this.flutter(t, _c.copy(middle).addScaledVector(away, i * 0.5), _d.copy(away).multiplyScalar(2.4), 14 + lost * 0.4, 1.5);
      if (type === 'fire') this.warm(t, foot < radius ? 0.5 : 0);
      if (foot >= radius || this.net?.guest || t.phase !== 'up') continue;
      t.hp -= amount * share * (1 - foot / radius) * TreeTuning.worth[type];
      if (t.hp > 0) continue;
      t.owner = owner;
      this.snap(t, Math.atan2(t.spec.z - center.z, t.spec.x - center.x), center.y, 0.5 + 0.7 * (1 - foot / radius));
    }
  }

  /** The nuke's ring passes over them. */
  nuke(center: THREE.Vector3, max: number, speed: number): void {
    if (this.trees.length && !this.net?.guest) this.sweeps.push({ at: center.clone(), r: 0, max, speed, done: new Set() });
  }

  private scorch(t: Tree, center: THREE.Vector3, distance: number): void {
    if (!this.wake(t)) return;
    _d.set(t.spec.x - center.x, 0, t.spec.z - center.z).normalize();
    const away = _d.clone();
    this.flutter(t, _b.set(t.spec.x, t.spec.height - 0.6, t.spec.z), _c.copy(away).multiplyScalar(4), 50, 1.7);
    this.strip(t);
    this.blacken(t, 1);
    this.douse(t);
    for (const b of t.boughs) if (chance(t.id * 9, b.bone) < 0.4) this.shed(t, b, away);
    if (t.phase === 'up' && (distance < 38 || chance(t.id, 5) < 0.45)) this.snap(t, Math.atan2(away.z, away.x), 0.5 + chance(t.id, 6), 1.5);
  }

  private strip(t: Tree): void {
    for (let i = 0; i < t.size.length; i++) { t.spray[i] = 0; this.shrink(t, i, 0); }
  }

  // ---- fire ----------------------------------------------------------------------------------------------------

  heat(center: THREE.Vector3, radius: number, energy: number): void {
    for (const t of this.trees) {
      if (t.burning >= 0 || t.char >= 1) continue;
      _a.set(t.spec.x, t.phase === 'down' ? 0.4 : THREE.MathUtils.clamp(center.y, 0, t.spec.height), t.spec.z);
      const d = _a.distanceTo(center) - 0.3;
      if (d < radius) this.warm(t, energy * THREE.MathUtils.clamp(1 - d / (radius + 0.5), 0.3, 1));
    }
  }

  private warm(t: Tree, energy: number): void {
    if (t.burning >= 0 || t.char >= 1 || this.net?.guest) return;
    t.heat += energy;
    if (t.heat >= TreeTuning.ignite) this.ignite(t);
  }

  private ignite(t: Tree): void {
    if (t.burning >= 0 || t.char >= 1 || !this.wake(t)) return;
    t.burning = 0;
    t.dirty = true;
    this.stats.burnt++;
    this.ctx.audio.play('katana_energy_ignite', { position: _a.set(t.spec.x, 2.5, t.spec.z), pitch: 0.6, volume: 0.8 });
    t.loop = this.ctx.audio.startLoop?.('fire_burning_loop', { position: _a, volume: 0.9, fadeIn: 0.8 }) ?? null;
  }

  private douse(t: Tree): void {
    t.burning = -1;
    t.loop?.stop(1);
    t.loop = null;
  }

  /** From the foot up: the leaves at the front go black, then go. */
  private burn(t: Tree, dt: number): void {
    const { fx } = this.ctx, before = t.burning;
    t.burning += dt / TreeTuning.burn;
    const front = (t.burning - 0.1) * 1.35, low = t.spec.height - 2.6;
    for (let i = 0; i < t.size.length; i++) {
      if (!t.size[i]) continue;
      const h = THREE.MathUtils.clamp((t.mid[i * 3 + 1]! - low) / 3.6, 0, 1) * 0.8 + chance(t.id, i) * 0.2;
      if (!t.blacked[i] && front > h) {
        t.blacked[i] = 1;
        const s = this.leafSpan(t, i), v = s.from + (i % SPRAYS) * 8;
        this.tone(s, v, v + 8, 0.09);
      } else if (front > h + 0.2) this.shrink(t, i, 0);
      else if (front > h + 0.1) this.shrink(t, i, 1);
    }
    this.blacken(t, Math.min(1, Math.floor(t.burning * 8) / 8));
    // On the outside of the sprays the fire has reached: inside the crown the leaves would hide it.
    const licks = Math.sin(Math.PI * Math.min(1, t.burning)) * 90 * dt + Math.random();
    for (let n = Math.floor(licks); n > 0; n--) {
      let i = -1;
      for (let k = 0; k < 6 && i < 0; k++) { const j = Math.floor(Math.random() * t.size.length); if (t.blacked[j]) i = j; }
      if (i < 0) continue;
      const b = t.boughs[Math.floor(i / SPRAYS)]!;
      if (b.state === 1) continue;
      _b.set(t.mid[i * 3]!, t.mid[i * 3 + 1]!, t.mid[i * 3 + 2]!);
      if (t.size[i]) { _a.set(_b.x - t.spec.x, 0.25, _b.z - t.spec.z).normalize(); _b.addScaledVector(_a, 0.45); }
      _b.sub(b.at).applyQuaternion(b.q).add(b.p);
      fx.flameLick?.(_b, 0.9 + Math.random() * 0.8, 1);
      if (Math.random() < 0.14) fx.smokeWisp?.(_b, 1.7, 0.6);
      if (Math.random() < 0.06) fx.embers(_b, 4, 0.6);
    }
    if (Math.random() < dt * 14) {
      _b.set(t.spec.x, 0.4 + Math.random() * 2.4, t.spec.z).applyQuaternion(t.q).add(t.p);
      if (_b.y > 0) fx.flameLick?.(_b, 0.5, 0.8);
    }
    // Held in the crown: the disc faces the camera, and the ground would cut it off along a line.
    if (Math.random() < dt * 9) {
      _a.set(t.spec.x, t.spec.height - 1, t.spec.z).applyQuaternion(t.q).add(t.p);
      if (_a.y > 2) fx.fireGlow?.(_a, 2, 0.5 * Math.sin(Math.PI * Math.min(1, t.burning)));
    }
    if (t.burning < 1) return;
    this.douse(t);
    this.strip(t);
    this.blacken(t, 1);
    t.hp = Math.min(t.hp, TreeTuning.trunk * 0.5);
    t.dirty = before >= 0;
  }

  // ---- the fall ------------------------------------------------------------------------------------------------

  /** The trunk breaks at a height and starts over towards `yaw`. */
  snap(t: Tree, yaw: number, height: number, speed: number): void {
    if (t.phase !== 'up' || !this.wake(t)) return;
    t.phase = 'falling';
    t.yaw = ((Math.round(yaw * 1000) % 6283) + 6283) % 6283 / 1000;
    t.cut = Math.round(THREE.MathUtils.clamp(height, 0.45, 1.5) * 100) / 100;
    t.lean = 0.03;
    t.speed = speed;
    t.slip = 0;
    t.owner ??= this.net?.owner() ?? null;
    t.dirty = this.stale = true;
    this.stats.snapped++;
    this.nextTell = 0;
    this.tear(t);
    this.stump(t);
    t.spec.collider.setCollisionGroups(0);
    t.stump = this.box(t, _a.set(t.spec.x, t.cut / 2, t.spec.z), _b.set(0.17, t.cut / 2, 0.17), null);
    for (const g of this.gouges) if (g.tree === t && _a.setFromMatrixPosition(g.at).y < t.cut) g.below = true;
    const at = new THREE.Vector3(t.spec.x, t.cut, t.spec.z), { fx, audio } = this.ctx;
    this.ctx.events?.emit('world:coverGone', { position: at.clone().setY(0) });
    fx.chips(at, 0xe0b070, 22);
    fx.dust(at, UP, 0.7);
    audio.play('wood_destroyed', { position: at, pitch: 0.9, volume: 1, pitchJitter: 0.08 });
    audio.play('door_split', { position: at, pitch: 0.55, volume: 0.8 });
    for (let i = 0; i < 9; i++) {
      const l = 0.08 + 0.2 * chance(t.id, i + 20);
      _a.copy(at).add(_c.set((chance(t.id, i) - 0.5) * 0.3, (chance(t.id, i + 30) - 0.5) * 0.4, (chance(t.id, i + 40) - 0.5) * 0.3));
      _c.set(Math.cos(t.yaw) * 2 + (chance(t.id, i + 50) - 0.5) * 5, 1 + 3 * chance(t.id, i + 60), Math.sin(t.yaw) * 2 + (chance(t.id, i + 70) - 0.5) * 5);
      this.debris.throw('plywood', _a, _q.setFromAxisAngle(UP, i), _b.set(l, 0.014, 0.03), _c, 12, [0.85 - 0.75 * t.char, 0.58 - 0.5 * t.char, 0.32 - 0.28 * t.char]);
    }
  }

  private box(t: Tree, at: THREE.Vector3, half: THREE.Vector3, q: THREE.Quaternion | null): RAPIER.Collider {
    const c = this.ctx.physics.addStaticBox(at, half, q, 'concrete');
    c.setCollisionGroups(FREE);
    this.byCollider.set(c.handle, t);
    return c;
  }

  /** Where the trunk is at a lean: over the hinge at the cut, and off the stump once it is well down. */
  private swingTo(t: Tree, lean: number): void {
    const cx = Math.cos(t.yaw), cz = Math.sin(t.yaw);
    t.q.setFromAxisAngle(_axis.set(cz, 0, -cx), lean);
    const r = trunkAt(t.spec, t.cut, _a), slip = t.slip * t.slip * (3 - 2 * t.slip);
    _b.copy(_a).applyQuaternion(t.q);
    t.p.set(_a.x + cx * 0.45 * slip - _b.x, t.cut + (r + 0.02 - t.cut) * slip - _b.y, _a.z + cz * 0.45 * slip - _b.z);
  }

  /** A height on the trunk, where it is now. */
  private spot(t: Tree, y: number, out: THREE.Vector3): THREE.Vector3 {
    trunkAt(t.spec, y, out);
    return out.applyQuaternion(t.q).add(t.p);
  }

  /** As the foot comes down off the stump the trunk turns over what it lies on, so it never sinks into it. */
  private settle(t: Tree): void {
    for (let i = 0; i < 60; i++) {
      this.swingTo(t, t.lean);
      if (t.lean < 0.95 || this.spot(t, t.bear, _c).y >= t.bed) return;
      t.lean -= 0.01;
    }
  }

  private pose(t: Tree): void {
    this.parts.poseBone(t.spec.trunk, _m.compose(t.p, t.q, _one));
    for (const b of t.boughs) {
      if (b.state) continue;
      b.q.copy(t.q);
      b.p.copy(b.at).applyQuaternion(t.q).add(t.p);
      // The ones underneath give way instead of going through the ground.
      const reach = _a.subVectors(b.tip, b.at).applyQuaternion(t.q), long = reach.length(), want = 0.3 - b.p.y;
      if (reach.y < want) {
        const flat = Math.hypot(reach.x, reach.z), from = Math.atan2(reach.y, flat), to = Math.asin(THREE.MathUtils.clamp(want / long, -1, 1));
        if (flat > 0.05) _axis.set(-reach.z / flat, 0, reach.x / flat); else _axis.set(-Math.sin(t.yaw), 0, Math.cos(t.yaw));
        b.q.premultiply(_q.setFromAxisAngle(_axis, to - from));
      }
      this.poseBough(b);
    }
    for (let i = 0; i < this.gouges.length; i++) if (this.gouges[i]!.tree === t && !this.gouges[i]!.below) this.markAt(i);
  }

  /** Whether the trunk meets something between where it is and `lean`. Loose things in the way take the blow first. */
  private meets(t: Tree, lean: number, strike: boolean): boolean {
    const q0 = _q2.copy(t.q), p0 = _o.copy(t.p), top = t.spec.height - 0.5;
    this.swingTo(t, lean);
    let stop = false;
    for (let i = 0; i < 5 && !stop; i++) {
      const up = Math.max(t.cut + 0.7, top - (4 - i) * 0.9);
      trunkAt(t.spec, up, _a);
      const from = _b.copy(_a).applyQuaternion(q0).add(p0), to = _c.copy(_a).applyQuaternion(t.q).add(t.p);
      if (to.y < 0.07) { stop = true; t.bear = up; t.bed = 0.08; break; }
      _d.subVectors(to, from);
      const far = _d.length();
      if (far < 1e-5) continue;
      _d.multiplyScalar(1 / far);
      const hit = this.ctx.physics.raycast(from, _d, far + 0.1, CG.World, c => this.byCollider.get(c.handle) !== t);
      if (!hit?.collider) continue;
      const c = hit.collider, h = c.handle;
      if (!strike || t.struck.has(h) || !(this.host.isProp(c) || this.ctx.world?.objects?.isBreakableGlass?.(c))) { stop = true; t.bear = up; t.bed = hit.point.y + 0.08; break; }
      t.struck.add(h);
      const at = hit.point.clone();
      t.speed *= 0.85;
      this.smash(t, at, 0.9, 300);
    }
    if (stop) { t.q.copy(q0); t.p.copy(p0); }
    return stop;
  }

  /** What the tree does to the props and glass it comes down on. Only the host's tree does it. */
  private smash(t: Tree, at: THREE.Vector3, radius: number, amount: number): void {
    if (this.net?.guest) return;
    const run = (): void => {
      if (amount) this.host.blast(at, radius, amount, 'tree');
      this.host.shatterGlassInRadius(at, radius, 'tree');
      (this.ctx.world?.objects as { destruction?: { shatterGlassInRadius(c: THREE.Vector3, r: number, s: string): number } } | undefined)?.destruction?.shatterGlassInRadius(at, radius, 'tree');
    };
    if (this.net) this.net.as(t.owner, run); else run();
  }

  /** The glass the crown whips against goes: the leaves reach a metre and a half past the wood, and a sill is higher than a lying bough. */
  private smashGlass(t: Tree): void {
    for (const b of t.boughs) if (!b.state) this.smash(t, _a.subVectors(b.tip, b.at).applyQuaternion(b.q).add(b.p).clone(), 2.1, 0);
  }

  private crush(t: Tree): void {
    const { enemies, player } = this.ctx, top = t.spec.height;
    const foot = this.spot(t, t.cut + 0.3, _a), tip = this.spot(t, top - 0.45, _b);
    const on = (at: THREE.Vector3): number => {
      _c.subVectors(tip, foot);
      const k = THREE.MathUtils.clamp(_d.subVectors(at, foot).dot(_c) / _c.lengthSq(), 0, 1);
      const d = _d.copy(foot).addScaledVector(_c, k).distanceTo(at);
      return d < 0.85 ? 2 : k > 0.55 && d < 1.8 ? 1 : 0;
    };
    const dir = _r.set(Math.cos(t.yaw), -0.6, Math.sin(t.yaw)).normalize();
    if (!this.net?.guest && enemies?.query) {
      const n = enemies.query(_p.lerpVectors(foot, tip, 0.5), top, this.near);
      for (let i = 0; i < n; i++) {
        const e = this.near[i]!;
        if (!e.alive || t.hurt.has(e.uid)) continue;
        const how = on(e.center);
        if (!how) continue;
        t.hurt.add(e.uid);
        const deal = (): void => { enemies.applyDamage(e, { amount: how === 2 ? TreeTuning.crush : TreeTuning.brushEnemy, type: 'crush', point: e.center.clone(), dir: dir.clone(), force: how === 2 ? 90 : 30, source: 'structural_collapse' }); };
        if (this.net) this.net.as(t.owner, deal); else deal();
      }
    }
    if (!(player?.position instanceof THREE.Vector3) || !player.alive || t.hurt.has(-1)) return;
    const how = on(_p.copy(player.position).setY(player.position.y + 0.3));
    if (!how) return;
    t.hurt.add(-1);
    const deal = (): void => player.takeDamage({ amount: how === 2 ? TreeTuning.crushPlayer : TreeTuning.brushPlayer, from: foot.clone(), type: 'crush', source: 'structural_collapse' });
    if (this.net?.feelHere) this.net.feelHere(deal); else deal();
  }

  private fall(t: Tree, dt: number): void {
    t.speed += TreeTuning.topple * Math.sin(Math.min(t.lean, 1.5)) * dt;
    if (t.lean > 0.95 && t.slip < 1) {
      t.slip = Math.min(1, t.slip + dt * 2.6);
      if (t.bed >= 0) this.settle(t);
    }
    const next = t.lean + t.speed * dt;
    if (this.meets(t, next, true)) {
      const speed = t.speed;
      if (speed > 0.45) {
        t.speed = -0.17 * speed;
        this.crash(t, speed);
        return;
      }
      // Its butt still has to come down off the stump.
      if (t.lean > 0.95 && t.slip < 1) return this.pose(t);
      return this.rest(t);
    }
    t.lean = next;
    if (t.speed > 0.5) this.crush(t);
    this.pose(t);
    // The crown goes through windows and shakes loose what it brushes.
    if (t.speed > 0.6 && Math.floor(this.time * 9) !== Math.floor((this.time - dt) * 9)) {
      this.smash(t, _a.set(t.spec.x, t.spec.height - 0.2, t.spec.z).applyQuaternion(t.q).add(t.p).clone(), 2, 70);
      this.smashGlass(t);
    }
  }

  private crash(t: Tree, speed: number): void {
    const { fx, audio, camera, player } = this.ctx, hard = Math.min(1, speed / 2.2), top = t.spec.height;
    const crown = _a.set(t.spec.x, top - 0.6, t.spec.z).applyQuaternion(t.q).add(t.p).clone();
    audio.play('wood_destroyed', { position: crown, pitch: 0.7, volume: hard, pitchJitter: 0.08 });
    audio.play('body_thud', { position: crown, pitch: 0.5, volume: hard });
    if (hard < 0.35) return;
    for (let i = 0; i < 4; i++) {
      this.spot(t, t.cut + (top - t.cut - 0.5) * (i / 3), _b);
      if (_b.y < 1) fx.dust(_c.copy(_b).setY(0.05), UP, 1.1 * hard);
    }
    let lost = 0;
    for (let i = 0; i < t.size.length; i++) if (t.size[i] && chance(t.id + speed, i) < 0.32 * hard) { t.spray[i] = 0; this.shrink(t, i, 0); lost++; }
    if (lost) for (let i = 0; i < 3; i++) this.flutter(t, _b.copy(crown).add(_c.set((i - 1) * 0.9, 0.3, (i % 2) * 0.9)), _d.set(0, 1.5, 0), 26 * hard, 1.4);
    if (!this.net?.guest) for (const b of t.boughs) if (!b.state && chance(t.id + 3, b.bone) < 0.22 * hard) this.shed(t, b, _d.set(Math.cos(t.yaw), 0, Math.sin(t.yaw)));
    for (let i = 0; i < 3; i++) this.smash(t, _b.lerpVectors(_c.set(t.spec.x, t.cut + 1, t.spec.z).applyQuaternion(t.q).add(t.p), crown, i / 2).clone(), 1.1, 220 * hard);
    this.smashGlass(t);
    this.crush(t);
    if (player?.position instanceof THREE.Vector3) camera?.addTrauma?.(THREE.MathUtils.clamp(1 - player.position.distanceTo(crown) / 16, 0, 1) * 0.4 * hard);
  }

  /** Down: one box along it, and nobody walks through. */
  private rest(t: Tree, quiet = false): void {
    t.phase = 'down';
    t.speed = 0;
    t.stood = this.time + 0.5;
    t.dirty = this.stale = true;
    this.pose(t);
    if (!quiet) this.smashGlass(t);
    const top = t.spec.height - 0.9;
    const foot = this.spot(t, t.cut, _a), end = this.spot(t, top, _b);
    const long = _d.subVectors(end, foot).length();
    _q.setFromUnitVectors(UP, _d.multiplyScalar(1 / long));
    t.collider = this.box(t, _c.lerpVectors(foot, end, 0.5), _r.set(0.13, long / 2, 0.13), _q);
    // As much of it as is too low to pass under.
    const flat = Math.hypot(end.x - foot.x, end.z - foot.z), rise = end.y - foot.y, low = flat * (rise > 0 ? Math.min(1, Math.max(0, 1.7 - foot.y) / Math.max(rise, 0.01)) : 1);
    if (this.nav && low > 0.3) {
      const ux = Math.cos(t.yaw), uz = Math.sin(t.yaw);
      t.nav = [foot.x + ux * low / 2, foot.z + uz * low / 2, ux, uz, low / 2];
      this.nav.setBlocked(t.nav[0], t.nav[1], 0, ux, uz, low / 2, 0.35, true);
    }
    if (!quiet) this.ctx.audio.play('gear_rustle', { position: end, pitch: 0.6, volume: 0.6 });
  }

  private lift(t: Tree): void {
    if (t.collider) this.drop(t.collider);
    t.collider = null;
    if (t.nav) this.nav?.setBlocked(t.nav[0], t.nav[1], 0, t.nav[2], t.nav[3], t.nav[4], 0.35, false);
    t.nav = null;
  }

  private drop(c: RAPIER.Collider): void {
    this.byCollider.delete(c.handle);
    this.ctx.physics.world.removeCollider(c, false);
  }

  // ---- frame ---------------------------------------------------------------------------------------------------

  update(dt: number): void {
    if (!this.trees.length) return;
    this.time += dt;
    for (let i = this.sweeps.length - 1; i >= 0; i--) {
      const s = this.sweeps[i]!;
      s.r += s.speed * dt;
      for (const t of this.trees) {
        const d = Math.hypot(t.spec.x - s.at.x, t.spec.z - s.at.z);
        if (d > s.r || d > s.max || s.done.has(t.id)) continue;
        s.done.add(t.id);
        this.scorch(t, s.at, d);
      }
      if (s.r > s.max) this.sweeps.splice(i, 1);
    }
    let falling = false;
    for (const t of this.trees) {
      t.bursts = 0;
      if (t.heat > 0) t.heat = Math.max(0, t.heat - dt * 0.12);
      if (!t.touched) continue;
      if (t.phase === 'falling') {
        falling = this.stale = true;
        this.fall(t, Math.min(dt, 0.05));
      } else if (t.phase === 'down' && this.time >= t.stood && t.lean < 1.5) {
        // What it leans on may have gone.
        t.stood = this.time + 0.5;
        const q = _q.copy(t.q).clone(), p = t.p.clone();
        if (!this.meets(t, t.lean + 0.05, false)) {
          this.lift(t);
          t.phase = 'falling';
          t.speed = 0.1;
          t.struck.clear();
        }
        t.q.copy(q);
        t.p.copy(p);
      }
      if (t.burning >= 0) {
        const wet = this.net?.guest ? undefined : (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
        if (wet?.at(_a.set(t.spec.x, 1, t.spec.z))) { wet.hiss(_a.setY(2.2), 1.6); this.douse(t); t.dirty = true; }
        else this.burn(t, dt);
      }
      for (const b of t.boughs) {
        if (b.state !== 1) continue;
        const age = this.time - b.since, y = b.from.y - 4.9 * age * age, k = Math.min(1, age / Math.sqrt(Math.max(0.05, b.from.y - b.floor) / 4.9));
        this.stale = true;
        if (y <= b.floor) {
          this.lay(t, b);
          this.ctx.audio.play('wood_crunch', { position: b.p, pitch: 0.8, volume: 0.6, pitchJitter: 0.2 });
          this.flutter(t, _b.copy(b.tip).sub(b.at).applyQuaternion(b.q).add(b.p), _d.set(0, 1, 0), t.char >= 1 ? 0 : 18, 0.8);
          continue;
        }
        b.q.slerpQuaternions(b.qa, b.qb, k * k);
        b.p.copy(b.from).addScaledVector(b.drift, k).setY(y);
        this.poseBough(b);
      }
    }
    if (this.stale && this.time >= this.shadowAt) {
      this.stale = false;
      this.shadowAt = this.time + (falling ? 0.12 : 0.4);
      (this.ctx.render as { refreshStaticShadows?(): void } | undefined)?.refreshStaticShadows?.();
    }
    if (this.net && !this.net.guest && this.time >= this.nextTell) {
      this.nextTell = this.time + 0.25;
      for (const t of this.trees) if (t.dirty) { t.dirty = false; this.net.tree?.(this.row(t)); }
    }
  }

  // ---- co-op ---------------------------------------------------------------------------------------------------

  /** One tree: number, phase and fire, yaw, cut, lean, char, boughs off, then the sprays that are gone, eighteen to a number. */
  private row(t: Tree): number[] {
    const out = [t.id, (t.phase === 'up' ? 0 : t.phase === 'falling' ? 1 : 2) + (t.burning >= 0 ? 4 : 0), Math.round(t.yaw * 1000), Math.round(t.cut * 100), Math.max(0, Math.round(t.lean * 1000)), Math.round(t.char * 100),
      t.boughs.reduce((n, b, i) => n + (b.state ? 1 << i : 0), 0)];
    for (let i = 0; i < t.size.length; i += 18) {
      let n = 0;
      for (let j = 0; j < 18 && i + j < t.size.length; j++) if (!t.size[i + j]) n |= 1 << j;
      out.push(n);
    }
    return out;
  }

  /** Host: every tree that is not whole. */
  state(): number[][] { return this.trees.filter(t => t.touched).map(t => this.row(t)); }

  /** Guest: a tree as the host has it. `late`: this world has just come up, so it is simply that way. */
  adopt(row: readonly number[], late: boolean): void {
    const t = this.trees[row[0]!];
    if (!t || row.length !== 7 + Math.ceil(t.size.length / 18)) return;
    const phase = row[1]! & 3, fire = !!(row[1]! & 4);
    if (!row.slice(1).some(n => n > 0)) return this.restore(t);
    if (!this.wake(t)) return;
    for (let i = 0; i < t.size.length; i++) if (row[7 + Math.floor(i / 18)]! >> (i % 18) & 1) { t.spray[i] = 0; this.shrink(t, i, 0); }
    const push = _r.set(Math.cos(row[2]! / 1000), 0, Math.sin(row[2]! / 1000)).clone();
    if (phase && t.phase === 'up') {
      this.snap(t, row[2]! / 1000, row[3]! / 100, 0.35);
      if (late && phase === 2) {
        t.lean = row[4]! / 1000;
        t.slip = t.lean > 0.95 ? 1 : 0;
        this.swingTo(t, t.lean);
        this.rest(t, true);
      }
    }
    if (phase === 2 && t.phase === 'down' && Math.abs(t.lean - row[4]! / 1000) > 0.03) {
      this.lift(t);
      t.lean = row[4]! / 1000;
      t.slip = t.lean > 0.95 ? 1 : 0;
      this.swingTo(t, t.lean);
      this.rest(t, true);
    }
    t.boughs.forEach((b, i) => { if (row[6]! >> i & 1) this.shed(t, b, push, late); });
    if (row[5]! >= 100) this.douse(t);
    this.blacken(t, Math.min(1, row[5]! / 100));
    if (fire) this.ignite(t);
    // Water put it out.
    else if (t.burning >= 0 && row[5]! < 100) this.douse(t);
    t.dirty = false;
  }

  // ---- reset ---------------------------------------------------------------------------------------------------

  private restore(t: Tree): void {
    if (!t.touched) return;
    for (const w of t.was!) {
      (w.attribute.array as Float32Array).set(w.data, w.from);
      w.attribute.addUpdateRange(w.from, w.data.length);
      w.attribute.needsUpdate = true;
    }
    this.douse(t);
    this.lift(t);
    if (t.stump) this.drop(t.stump);
    t.stump = null;
    t.spec.collider.setCollisionGroups(FREE);
    this.fresh(t);
    _m.identity();
    this.parts.poseBone(t.spec.trunk, _m);
    for (const b of t.boughs) this.parts.poseBone(b.bone, _m.identity());
    this.stumps?.setMatrixAt(t.id, _m.makeScale(0, 0, 0));
    if (this.stumps) this.stumps.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.gouges.length; i++) if (this.gouges[i]!.tree === t) { this.gouges[i]!.at.makeScale(0, 0, 0); this.gouges[i]!.below = true; this.markAt(i); }
    t.dirty = this.stale = true;
  }

  reset(): void {
    this.sweeps.length = 0;
    for (const t of this.trees) this.restore(t);
    this.gouges.length = this.gouge = 0;
    if (this.marks) { this.marks.count = 0; this.marks.visible = false; }
    if (this.stumps) this.stumps.visible = false;
  }

  dispose(): void {
    for (const t of this.trees) t.loop?.stop(0);
    this.marks?.geometry.dispose();
    this.stumps?.geometry.dispose();
    this.root.removeFromParent();
  }
}

/** Metres between a round and a bough. */
function gap(o: THREE.Vector3, d: THREE.Vector3, length: number, a: THREE.Vector3, b: THREE.Vector3): number {
  let best = Infinity;
  for (let i = 0; i <= 8; i++) {
    const x = a.x + (b.x - a.x) * i / 8 - o.x, y = a.y + (b.y - a.y) * i / 8 - o.y, z = a.z + (b.z - a.z) * i / 8 - o.z;
    const k = Math.max(0, Math.min(length, x * d.x + y * d.y + z * d.z));
    best = Math.min(best, Math.hypot(x - d.x * k, y - d.y * k, z - d.z * k));
  }
  return best;
}
