/**
 * Fixed furniture that comes apart: desks, cabinets, shelves, sofas, counters, signs and lamps. Part of the props that break
 * (world/breakables.ts owns one and routes hits, blasts, falls and resets here).
 *
 * A map writes each thing as an item made of parts (`FurnitureSet`): real geometry in the merged buffers, one draw a material for the
 * whole building. Every vertex knows its part and every part has one bone. Until something moves the plain meshes are drawn and
 * nothing here costs anything; from the first broken part the same buffers are drawn skinned, so a drawer that springs open, a shelf
 * that drops or half a desk top on the floor is that very piece, moved. Nothing is copied, nothing pops, and it stays where it fell.
 *
 * A part has health, a material (`Stuff`) that says how it answers, and what it rests on (`on`, `need`): when too few of those still
 * stand it comes down too, which is how a shelf unit or a desk collapses. An item keeps the single collider the map gave it, and so
 * the same cover and nav, until its first part goes; from then on each big part left standing has its own. What has come loose
 * collides with the world only while it moves, so wreckage never blocks a way.
 *
 * Caps: `FurnitureTuning.bodies` real bodies at once, by graphics level. Past it a part falls on a cheap arc instead.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type BakedLight, type Ctx, type ImpactSurface, type LoopHandle, type SurfaceKind } from '../core/contracts';
import { groups } from '../physics/Physics';
import type { PropLink } from './breakables';
import type { Debris, DebrisMat } from './debris';
import type { Carried } from './carriers';
import { Geo, isEmissive, type Bucket, type Mat } from './kit/geo';
import { foliageShadow } from './kit/foliage';
import type { Kit } from './kit/kit';
import type { TreeSpec } from './trees';
import type { GateSpec } from './gates';
import type { FlipSpec } from './flipTables';
import { Burning, FUELS } from './flammable';
import { classifyDamageSource } from './destructionMaterials';
import { WaterTuning, type WaterField, type WaterSource } from './water';

export const FurnitureTuning = {
  /** Parts moving as real bodies at once, by graphics level. */
  bodies: [12, 22, 36, 48] as readonly number[],
  /** Seconds slow before a part is left where it lies, and the longest it may tumble. */
  settle: 0.45,
  maxFlight: 6,
  /** A light thing this near a hit goes with it. */
  splash: 0.32,
  /** What a part's written health is worth. The big boxes that serve as cover (over 200) keep all of it. */
  tough: 0.55,
  /** Parts on the floor one blast throws again. */
  rethrow: 14,
  /** Seconds after a lamp goes out before the light is baked again: a burst across a ceiling is one bake. */
  relight: 0.25,
  /** What a lamp's light keeps once all of its fittings are out: dark, but a man in there still shows. */
  ember: 0.18,
  gravity: 16,
  /** Holed pipes and sprinklers running at once (the oldest stops), and the seconds one runs: full, then down to nothing. */
  leaks: 10,
  leakFull: 9,
  leakFor: 14,
  /** The same for a sprinkler the fire set off itself. */
  rainFull: 24,
  rainFor: 30,
  /** Heat under a head that sets it off (a patch of napalm is about 0.9 a second), how fast it cools, the most it takes in a second, and seconds before a dry one may go again. */
  trip: 4.5,
  tripCool: 0.45,
  tripRate: 1.9,
  tripRest: 40,
  /** What a flame's damage counts for on something that burns: it is there to light it, not to knock it down. */
  flame: 0.12,
  /** A body through a blind: how fast at most it is thrown (rad/s) and how far, then its swing back: the pull and what stops it. */
  brush: { speed: 8, far: 1.3, spring: 34, damp: 2.4 },
  /** Seconds a blind clatters after it is touched. */
  clatter: 2.6,
};

/** What a part is made of. */
export type Stuff = 'wood' | 'board' | 'metal' | 'cloth' | 'paper' | 'plastic' | 'electronics' | 'ceramic' | 'lamp' | 'glass' | 'stone' | 'soil' | 'shrub';

interface StuffDef {
  hp: number;
  /** How a round lands on it (fx/recipes/impacts.ts) and what its collider says it is. */
  impact: ImpactSurface;
  surface: SurfaceKind;
  /** Pieces it breaks into when shot to nothing. 0: it comes away whole. */
  shatter: number;
  /** Breaks when it hits the floor. */
  brittle: boolean;
  debris: DebrisMat;
  chip: number;
  sound: string;
  pitch: number;
  /** Landing. */
  thud: string;
  thudPitch: number;
}

const STUFF: Record<Stuff, StuffDef> = {
  wood: { hp: 52, impact: 'wood', surface: 'concrete', shatter: 4, brittle: false, debris: 'plywood', chip: 0xb98a58, sound: 'body_thud', pitch: 1.7, thud: 'body_thud', thudPitch: 1.5 },
  board: { hp: 40, impact: 'wood', surface: 'concrete', shatter: 4, brittle: false, debris: 'plywood', chip: 0xd8c8a8, sound: 'body_thud', pitch: 1.9, thud: 'body_thud', thudPitch: 1.7 },
  metal: { hp: 95, impact: 'sheet', surface: 'metal', shatter: 0, brittle: false, debris: 'steelDark', chip: 0x9aa2aa, sound: 'metal_clang', pitch: 1.5, thud: 'metal_clang', thudPitch: 1.25 },
  cloth: { hp: 70, impact: 'upholstery', surface: 'concrete', shatter: 0, brittle: false, debris: 'plaster', chip: 0xe9e2cf, sound: 'body_thud', pitch: 1.1, thud: 'body_thud', thudPitch: 0.9 },
  paper: { hp: 18, impact: 'paper', surface: 'concrete', shatter: 0, brittle: false, debris: 'plaster', chip: 0xf0ece0, sound: 'body_thud', pitch: 2.1, thud: 'body_thud', thudPitch: 1.9 },
  plastic: { hp: 14, impact: 'electronics', surface: 'concrete', shatter: 0, brittle: false, debris: 'plaster', chip: 0x33363c, sound: 'body_thud', pitch: 2.3, thud: 'body_thud', thudPitch: 2.2 },
  electronics: { hp: 22, impact: 'electronics', surface: 'metal', shatter: 0, brittle: false, debris: 'steelDark', chip: 0x4a5058, sound: 'electric_zap', pitch: 1.2, thud: 'metal_clang', thudPitch: 1.7 },
  ceramic: { hp: 5, impact: 'plaster', surface: 'concrete', shatter: 3, brittle: true, debris: 'plaster', chip: 0xf2f0ea, sound: 'frozen_shatter', pitch: 1.6, thud: 'frozen_shatter', thudPitch: 1.6 },
  lamp: { hp: 10, impact: 'glass', surface: 'glass', shatter: 3, brittle: true, debris: 'glass', chip: 0xe8f4ff, sound: 'glass_break', pitch: 1.5, thud: 'glass_break', thudPitch: 1.5 },
  glass: { hp: 10, impact: 'glass', surface: 'glass', shatter: 3, brittle: true, debris: 'glass', chip: 0xcfe8f4, sound: 'glass_break', pitch: 1.25, thud: 'glass_break', thudPitch: 1.3 },
  // A planter's walls, the earth in it and what grows there.
  stone: { hp: 240, impact: 'concrete', surface: 'concrete', shatter: 6, brittle: false, debris: 'concrete', chip: 0xa8a49c, sound: 'concrete_destroyed', pitch: 1.5, thud: 'body_thud', thudPitch: 0.8 },
  soil: { hp: 300, impact: 'dirt', surface: 'dirt', shatter: 7, brittle: false, debris: 'dirt', chip: 0x4a3424, sound: 'body_thud', pitch: 0.7, thud: 'body_thud', thudPitch: 0.7 },
  shrub: { hp: 90, impact: 'dirt', surface: 'dirt', shatter: 2, brittle: false, debris: 'plywood', chip: 0x2f5a24, sound: 'gear_rustle', pitch: 1.1, thud: 'gear_rustle', thudPitch: 0.9 },
};
/** Green of a planter's leaves in the air, linear. */
const SHRUB = [0.05, 0.17, 0.04] as const;

export interface PartSpec {
  stuff: Stuff;
  hp?: number;
  /** The parts of this item (by the number `part` returned) that hold it up, and how many of them it needs. Default one. */
  on?: readonly number[];
  need?: number;
  /** Big enough to stop a round and a body once the item is no longer whole. */
  solid?: boolean;
  /** A drawer or door: how far it springs out along the item's front before it comes off. */
  opens?: number;
  /** Sheets of paper that fly when it opens or goes. */
  paper?: number;
  /** Knocked off by a hit beside it. */
  light?: boolean;
  /** What a blast's damage counts for here. Default 1: for street things that shrug off a magazine and not a rocket. */
  blast?: number;
  /** Water behind it: a hit holes it and it runs for a while. A pipe jets where it was hit, a sprinkler rains. */
  leak?: 'pipe' | 'sprinkler';
  /** Hangs by its top edge from this point, clatters when touched, and swings aside for a body, which never stops against it. */
  sway?: readonly [number, number, number];
  /** Swings from this point, in the item's frame, before it drops: `axis` it turns about and the angle it comes to rest at. */
  hang?: { at: readonly [number, number, number]; axis: readonly [number, number, number]; angle: number };
}

export interface ItemSpec {
  /** Nothing in the map stands for it (a sign, a lamp): it gets a thin collider once the nav is sampled, so rounds find it. */
  thin?: boolean;
  /** Where it is fixed or stands, in the frame it is written in. What carries that point carries the item. */
  anchor?: readonly [number, number, number];
  /** Hung flat on a wall whose collider stands this far off the drawn face, towards +z: what a round finds comes out past it. */
  skin?: number;
}

interface Written { spec: PartSpec; first: number; item: number; on: number[] }

function health({ spec, def }: { spec: PartSpec; def: StuffDef }): number {
  const hp = spec.hp ?? def.hp;
  return hp > 200 ? hp : hp * FurnitureTuning.tough;
}

/** What a map writes its furniture into. */
export class FurnitureSet {
  readonly geo = new Geo();
  readonly parts: Written[] = [];
  readonly items: { m: Float64Array; anchor: readonly [number, number, number]; thin: boolean; skin: number; colliders: RAPIER.Collider[]; first: number; end: number }[] = [];
  /** For each bucket, the vertex count at which each part's run ends. */
  readonly runs = new Map<Bucket, [end: number, part: number][]>();
  private open = false;
  /** Bones that something else moves, and the trees that use them (world/trees.ts). A thing with one that nobody moves just shares the draws here. */
  bones = 0;
  readonly trees: TreeSpec[] = [];
  /** Security gates, whose wings are parts here (world/gates.ts). */
  readonly gates: GateSpec[] = [];
  /** Tables men can throw over, each an item here (world/flipTables.ts). */
  readonly tables: FlipSpec[] = [];

  constructor() {
    // One bucket a material, however many chunks it is cut into elsewhere: a part must not straddle two buffers.
    this.geo.setChunkBounds(-0.7e5, 2e5);
  }

  /** One piece of furniture at the kit's current frame. `fn` writes its parts with `part`; anything outside a part, or all of it, is `own`. */
  item(kit: Kit, spec: ItemSpec, fn: () => void, own: PartSpec = { stuff: 'metal' }): void {
    const first = this.parts.length;
    const it = { m: new Float64Array(kit.geo.m), anchor: spec.anchor ?? [0, 0.02, 0] as const, thin: spec.thin ?? false, skin: spec.skin ?? 0, colliders: [] as RAPIER.Collider[], first, end: first };
    this.items.push(it);
    it.colliders = kit.into(this.geo, fn);
    this.flush(() => this.add(own, first));
    it.end = this.parts.length;
  }

  /** One part of the item being written. Returns its number within the item, for `on`. */
  part(spec: PartSpec, fn: () => void): number {
    if (this.open) throw new Error('a part inside a part');
    const first = this.items[this.items.length - 1]!.first;
    this.flush(() => this.add({ stuff: 'metal' }, first));
    this.open = true;
    fn();
    this.open = false;
    const id = this.add(spec, first);
    this.flush(() => id);
    return id - first;
  }

  /** What `fn` draws gets a bone of its own, outside every item. Returns its number, for `Furniture.poseBone`. */
  bone(kit: Kit, fn: () => void): number {
    kit.into(this.geo, fn);
    const id = -1 - this.bones++;
    this.flush(() => id);
    return -1 - id;
  }

  private add(spec: PartSpec, first: number): number {
    this.parts.push({ spec, first, item: this.items.length - 1, on: (spec.on ?? []).map(i => i + first) });
    return this.parts.length - 1;
  }

  /** Gives every vertex written since the last call to a part. */
  private flush(part: () => number): void {
    let id = -1;
    for (const b of this.geo.buckets.values()) {
      let runs = this.runs.get(b);
      if (!runs) this.runs.set(b, runs = []);
      if ((runs[runs.length - 1]?.[0] ?? 0) === b.nv) continue;
      if (id < 0) id = part();
      runs.push([b.nv, id]);
    }
  }
}

const enum S { Whole, Open, Hung, Loose, Lying, Gone }

export interface Part {
  readonly id: number;
  readonly spec: PartSpec;
  readonly def: StuffDef;
  readonly item: Item;
  readonly above: Part[];
  readonly on: Part[];
  hp: number;
  /** 0..1, how burnt it is. */
  char: number;
  state: S;
  /** Middle and half size at home, in the item's axes. `w` is the middle as it was written: the same, unless the item was thrown over. */
  c: THREE.Vector3;
  readonly w: THREE.Vector3;
  readonly half: THREE.Vector3;
  readonly tint: [number, number, number];
  readonly lit: boolean;
  p: THREE.Vector3;
  q: THREE.Quaternion;
  collider: RAPIER.Collider | null;
  body: RAPIER.RigidBody | null;
  still: number;
  since: number;
  fallSpeed: number;
  /** A cheap fall: from, to, turning from, to, and how long it takes. */
  arc: { a: THREE.Vector3; b: THREE.Vector3; qa: THREE.Quaternion; qb: THREE.Quaternion; time: number } | null;
}

/** Whoever can throw a whole item over (world/flipTables.ts) hears what happens to it. */
export interface ItemKeeper {
  /** A blow on it. True: the keeper took it, and the part is not hurt. */
  struck(part: Part, amount: number, at: THREE.Vector3, push: THREE.Vector3, blast: boolean): boolean;
  /** That part has gone, or with null all of it, without a sound. */
  lost(part: Part | null): void;
}

export interface Item {
  readonly id: number;
  readonly q: THREE.Quaternion;
  /** `q` and `mid` as written. The very same objects, unless it has a keeper. */
  readonly wq: THREE.Quaternion;
  readonly wm: THREE.Vector3;
  keeper: ItemKeeper | null;
  /** Its keeper looks after what it collides with: it is never split into parts. */
  oneBox: boolean;
  readonly anchor: THREE.Vector3;
  readonly thin: boolean;
  /** A part of it sways: bodies go through it, whatever they hit it with. */
  readonly hung: boolean;
  readonly skin: number;
  readonly mid: THREE.Vector3;
  readonly reach: number;
  readonly whole: RAPIER.Collider[];
  readonly parts: Part[];
  split: boolean;
}

/** A part's code on the wire: open, hung, loose, gone, then alight and put out. */
export const MODES = 6;
const LIT = 4, OUT = 5;
const ROW = 256;
const WHOLE = groups(CG.World, 0xffff), SLIGHT = groups(CG.World, CG.Sturdy), HUNG = groups(CG.World, CG.Hung);
const solidity = (item: { thin: boolean; hung: boolean }): number => (item.hung ? HUNG : item.thin ? SLIGHT : WHOLE);
const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _h = new THREE.Vector3(), _d = new THREE.Vector3(), _k = new THREE.Vector3();
const _p1 = new THREE.Vector3();
const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();
const _m = new THREE.Matrix4();
const _e = new THREE.Euler();
const _t = { x: 0, y: 0, z: 0 }, _r = { x: 0, y: 0, z: 0, w: 1 }, _lv = { x: 0, y: 0, z: 0 };
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
const DOWN = new THREE.Vector3(0, -1, 0);
/** Seconds after a piece of the building goes in which what has fallen is looked at again. */
export const UNREST = 12;
const _ray = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete' as const, collider: null as RAPIER.Collider | null };
const chance = (id: number, salt: number): number => { const n = Math.sin(id * 12.9898 + salt * 78.233) * 43758.5453; return n - Math.floor(n); };

/** Bones without a skeleton: one matrix a part, written by hand. */
export class Bones extends THREE.Skeleton {
  readonly data: Float32Array;
  private readonly rows = new Set<number>();
  private sent = false;
  constructor(count: number) {
    super([]);
    const h = Math.max(1, Math.ceil((count * 4) / ROW));
    this.data = new Float32Array(ROW * h * 4);
    this.boneMatrices = this.data;
    this.boneTexture = new THREE.DataTexture(this.data, ROW, h, THREE.RGBAFormat, THREE.FloatType);
    for (let i = 0; i < count; i++) _m.identity().toArray(this.data, i * 16);
    this.boneTexture.needsUpdate = true;
    this.boneTexture.onUpdate = () => { this.sent = true; };
  }
  override update(): void { /* `set` writes the texture itself. */ }
  set(i: number, m: THREE.Matrix4): void {
    m.toArray(this.data, i * 16);
    this.rows.add(((i * 4) / ROW) | 0);
  }
  flush(): void {
    if (!this.rows.size) return;
    // three uploads a range as one row.
    // The first upload must be the whole of it.
    if (this.sent) for (const r of this.rows) this.boneTexture!.addUpdateRange(r * ROW * 4, ROW * 4);
    this.rows.clear();
    this.boneTexture!.needsUpdate = true;
  }
}

/**
 * A blind on the move: the rattle of a hit (`since`, `hard`), and how far a body has pushed it into the room (or out of the window, below
 * 0) and how fast it goes. `open`: someone has been through, so there is no pane behind it to stop it.
 */
interface Sway { p: Part; since: number; hard: number; angle: number; speed: number; touched: boolean; open: boolean }

export class Furniture {
  readonly root = new THREE.Group();
  readonly parts: Part[] = [];
  readonly items: Item[] = [];
  readonly stats = { hits: 0, off: 0, items: 0, arcs: 0, bodies: 0 };
  net: PropLink | null = null;
  /** A part has gone, with where it was: what stood on it falls (Breakables), cover there may be gone (enemies). */
  onGone: ((part: Part) => void) | null = null;
  private readonly byCollider = new Map<number, Item | Part>();
  /** Items that stand on a part of another one: they fall when it goes. */
  private readonly resting = new Map<Part, Item[]>();
  private readonly loose: Part[] = [];
  private readonly shrubs: Part[] = [];
  private readonly swinging: Part[] = [];
  private readonly swaying: Sway[] = [];
  /** What sways, for a body to brush aside. */
  private readonly hanging: Part[] = [];
  private readonly leaks: { p: Part; at: THREE.Vector3; dir: THREE.Vector3; since: number; due: number; loop: LoopHandle | null; long: boolean; wet: WaterSource | null }[] = [];
  /** The sprinkler heads, with how hot it is under each and when it last ran. */
  readonly heads: { p: Part; heat: number; at: number; ran: number; room: number }[] = [];
  /** What is alight (world/flammable.ts). */
  readonly fires: Burning<Part>;
  /** For each part its runs of vertices, and their colours before the first burn. */
  private readonly runs = new Map<number, { colour: THREE.BufferAttribute; from: number; to: number; clean: Uint8Array | null }[]>();
  private bones: Bones | null = null;
  private moved = false;
  private unrest = -1;
  private cursor = 0;
  private readonly still: THREE.Mesh[] = [];
  private readonly posed: THREE.SkinnedMesh[] = [];
  /** The leaves and their shadow, apart from the rest: only a hit on a tree makes them cost more. */
  private readonly leafStill: THREE.Object3D[] = [];
  private readonly leafPosed: THREE.Object3D[] = [];
  /** For each of `FurnitureSet.bone`'s bones, its vertices. */
  readonly spans: { mat: Mat; geometry: THREE.BufferGeometry; from: number; to: number }[][] = [];
  private time = 0;
  /** The baked lights that lamps here stand for: each with its fittings and its full strength. */
  private readonly lamps: { light: BakedLight; full: number; parts: Part[] }[] = [];
  private dimAt = -1;
  private nextThud = 0;
  /** Inside a fall or the host's word: no guess is raised. */
  private quiet = false;

  constructor(private readonly ctx: Ctx, private readonly set: FurnitureSet | undefined, private readonly debris: Debris,
    private readonly material: (m: Mat) => THREE.Material, private readonly lights: readonly BakedLight[] = []) {
    this.root.name = 'furniture';
    this.fires = new Burning<Part>(ctx, {
      box: (p, at, half) => { at.copy(p.p); half.copy(p.half); return p.state !== S.Gone; },
      char: (p, k) => this.blacken(p, k),
      lit: (p, on) => { if (this.net && !this.net.guest) this.net.parted?.(p.id * MODES + (on ? LIT : OUT)); },
      spent: p => this.burntOut(p),
    });
    this.root.matrixAutoUpdate = false;
    if (!set) return;
    const lo = set.parts.map(() => new THREE.Vector3(Infinity, Infinity, Infinity)), hi = set.parts.map(() => new THREE.Vector3(-Infinity, -Infinity, -Infinity));
    const tint = set.parts.map(() => [0, 0, 0, 0]), lit = set.parts.map(() => false);
    for (const [b, runs] of set.runs) {
      let v = 0;
      for (const [end, id] of runs) {
        if (id < 0) { v = end; continue; }
        const m = set.items[set.parts[id]!.item]!.m;
        if (isEmissive(b.mat) && b.mat !== 'signs' && b.mat !== 'printLit') lit[id] = true;
        for (; v < end; v++) {
          const x = b.p[v * 3]! - m[3]!, y = b.p[v * 3 + 1]! - m[7]!, z = b.p[v * 3 + 2]! - m[11]!;
          _v.set(m[0]! * x + m[4]! * y + m[8]! * z, m[1]! * x + m[5]! * y + m[9]! * z, m[2]! * x + m[6]! * y + m[10]! * z);
          lo[id]!.min(_v);
          hi[id]!.max(_v);
          for (let i = 0; i < 3; i++) tint[id]![i]! += b.c[v * 4 + i]! / 255;
          tint[id]![3]!++;
        }
      }
    }
    set.items.forEach((s, id) => {
      const m = s.m;
      const q = new THREE.Quaternion().setFromRotationMatrix(_m.set(m[0]!, m[1]!, m[2]!, 0, m[4]!, m[5]!, m[6]!, 0, m[8]!, m[9]!, m[10]!, 0, 0, 0, 0, 1));
      const world = (v: THREE.Vector3): THREE.Vector3 => v.applyQuaternion(q).add(_d.set(m[3]!, m[7]!, m[11]!));
      const box = new THREE.Box3();
      for (let i = s.first; i < s.end; i++) box.expandByPoint(lo[i]!).expandByPoint(hi[i]!);
      const mid = world(box.getCenter(new THREE.Vector3()));
      const item: Item = {
        id, q, wq: q, wm: mid, keeper: null, oneBox: false, anchor: world(new THREE.Vector3(...s.anchor)), thin: s.thin, hung: set.parts.slice(s.first, s.end).some(w => w.spec.sway), skin: s.skin, mid, reach: box.getSize(_v).length() / 2,
        whole: s.colliders, parts: [], split: false,
      };
      for (let i = s.first; i < s.end; i++) {
        const w = set.parts[i]!, n = tint[i]![3]! || 1;
        const c = world(new THREE.Vector3().addVectors(lo[i]!, hi[i]!).multiplyScalar(0.5));
        const def = STUFF[w.spec.stuff];
        const part: Part = {
          id: i, spec: w.spec, def, item, above: [], on: [], hp: health({ spec: w.spec, def }), char: 0, state: S.Whole, c, w: c, half: new THREE.Vector3().subVectors(hi[i]!, lo[i]!).multiplyScalar(0.5),
          tint: [tint[i]![0]! / n, tint[i]![1]! / n, tint[i]![2]! / n], lit: lit[i]!, p: c.clone(), q: q.clone(), collider: null, body: null, still: 0, since: 0, fallSpeed: 0, arc: null,
        };
        this.parts.push(part);
        if (w.spec.sway) this.hanging.push(part);
        item.parts.push(part);
        if (part.spec.stuff === 'shrub') this.shrubs.push(part);
        if (part.spec.leak === 'sprinkler') this.heads.push({ p: part, heat: 0, at: 0, ran: -Infinity, room: 0 });
      }
      this.items.push(item);
      for (const c of item.whole) this.byCollider.set(c.handle, item);
    });
    set.parts.forEach((w, i) => { for (const o of w.on) { this.parts[o]!.above.push(this.parts[i]!); this.parts[i]!.on.push(this.parts[o]!); } });
  }

  /** The geometry, once the map's occlusion is baked into it. */
  finish(): void {
    const set = this.set;
    if (!set || !(this.parts.length + set.bones)) return;
    const bones = this.bones = new Bones(this.parts.length + set.bones);
    for (let i = 0; i < set.bones; i++) this.spans.push([]);
    const group = set.geo.finish(this.material);
    const buckets = [...set.geo.buckets.values()].filter(b => b.ni > 0);
    [...group.children].forEach((child, i) => {
      const mesh = child as THREE.Mesh, g = mesh.geometry, b = buckets[i]!;
      const index = new Uint16Array(b.nv), weight = new Uint8Array(b.nv * 4);
      const colour = g.getAttribute('color') as THREE.BufferAttribute;
      let v = 0;
      for (const [end, id] of set.runs.get(b)!) {
        if (id >= 0 && FUELS[this.parts[id]!.spec.stuff]) {
          const run = { colour, from: v, to: end, clean: null }, known = this.runs.get(id);
          if (known) known.push(run); else this.runs.set(id, [run]);
        }
        if (id < 0) this.spans[-1 - id]!.push({ mat: b.mat, geometry: g, from: v, to: end });
        for (; v < end; v++) { index[v] = id < 0 ? this.parts.length - 1 - id : id; weight[v * 4] = 255; }
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(index, 1));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(weight, 4, true));
      mesh.name = `furniture:${b.mat}`;
      const leaves = b.mat === 'foliage', shadow = leaves ? foliageShadow(mesh) : null;
      const posed = new THREE.SkinnedMesh(g, mesh.material);
      posed.name = `${mesh.name}:moved`;
      posed.matrixAutoUpdate = posed.frustumCulled = posed.visible = false;
      posed.castShadow = mesh.castShadow;
      posed.receiveShadow = mesh.receiveShadow;
      posed.userData.staticShadow = true;
      posed.boundingSphere = g.boundingSphere!;
      posed.bind(bones, new THREE.Matrix4());
      (leaves ? this.leafStill : this.still).push(mesh);
      (leaves ? this.leafPosed : this.posed).push(posed);
      this.root.add(mesh, posed);
      if (shadow) {
        const cast = new THREE.SkinnedMesh(g, shadow.material);
        cast.name = `${shadow.name}:moved`;
        cast.matrixAutoUpdate = cast.frustumCulled = cast.visible = false;
        cast.castShadow = cast.userData.staticShadow = true;
        cast.layers.mask = shadow.layers.mask;
        cast.boundingSphere = g.boundingSphere!;
        cast.bind(bones, new THREE.Matrix4());
        this.leafStill.push(shadow);
        this.leafPosed.push(cast);
        this.root.add(shadow, cast);
      }
    });
    set.runs.clear();
    set.geo.clear();
  }

  /** Where one of `FurnitureSet.bone`'s bones is, from where it was written. */
  poseBone(i: number, m: THREE.Matrix4): void {
    this.bones?.set(this.parts.length + i, m);
  }

  /** Item `i` can be thrown over whole, by `keeper`. */
  keep(i: number, keeper: ItemKeeper): Item {
    const item = this.items[i]!;
    item.keeper = keeper;
    Object.assign(item, { wq: item.q.clone(), wm: item.mid.clone() });
    for (const p of item.parts) p.c = p.w.clone();
    return item;
  }

  /** What `collider` meets is item `item`. */
  own(collider: RAPIER.Collider, item: Item): void {
    this.byCollider.set(collider.handle, item);
  }

  /** All that is still on an item, turned by `turn` about `base` and moved by `shift` from where it was written. */
  place(item: Item, base: THREE.Vector3, turn: THREE.Quaternion, shift: THREE.Vector3): void {
    this.awaken();
    item.q.copy(turn).multiply(item.wq);
    item.mid.subVectors(item.wm, base).applyQuaternion(turn).add(base).add(shift);
    for (const p of item.parts) {
      p.c.subVectors(p.w, base).applyQuaternion(turn).add(base).add(shift);
      if (p.state > S.Open) continue;
      p.p.copy(p.c);
      p.q.copy(item.q);
      this.pose(p);
    }
    item.anchor.copy(item.mid).setY(base.y + 0.02);
  }

  /** What stands on an item goes flying: it is being thrown over. */
  shed(item: Item, push: THREE.Vector3): void {
    for (const p of item.parts) for (const on of this.resting.get(p) ?? []) this.fall(on, push);
  }

  /** Takes a part off: in pieces, or whole and flying, turning about `spin`. */
  takeOff(p: Part, push: THREE.Vector3, gone: boolean, spin?: THREE.Vector3): void {
    const was = this.quiet;
    this.quiet = true;
    this.off(p, push, gone ? S.Gone : S.Loose);
    if (spin) p.body?.setAngvel(spin, true);
    this.quiet = was;
  }

  /** `collider` is of an item its keeper has thrown over. */
  tipped(collider: RAPIER.Collider): boolean {
    const o = this.byCollider.get(collider.handle);
    return !!o && 'parts' in o && o.oneBox;
  }

  /** That part is still on its item. */
  on(p: Part): boolean {
    return p.state <= S.Open;
  }

  whole(id: number): boolean {
    return this.parts[id]?.state === S.Whole;
  }

  /** Turns a whole part of a thin item about the item's own upright axis, for what moves by itself (world/gates.ts). Turned out of the way it is out of a round's way too. */
  turn(id: number, angle: number): void {
    const p = this.parts[id];
    if (p?.state !== S.Whole || (!angle && !this.moved)) return;
    this.awaken();
    p.q.copy(p.item.q).multiply(_q2.setFromAxisAngle(AXES[1]!, angle));
    this.turnAbout(p, [0, 0, 0]);
    this.pose(p);
    const g = Math.abs(angle) > 0.6 ? 0 : solidity(p.item);
    if (p.item.split) p.collider?.setCollisionGroups(g);
    else for (const c of p.item.whole) c.setCollisionGroups(g);
  }

  /** Shows or hides a whole part where it is: a lamp's face over the one behind it. */
  show(id: number, on: boolean): void {
    const p = this.parts[id];
    if (p?.state !== S.Whole || (on && !this.moved)) return;
    this.awaken();
    if (on) this.pose(p);
    else this.bones?.set(p.id, _m.makeScale(0, 0, 0).setPosition(p.c));
  }

  /** A tree was hit: from here to the next reset all of it is drawn on its bones. */
  wakeTrees(): void {
    this.awaken();
    for (const m of this.leafStill) m.visible = false;
    for (const m of this.leafPosed) m.visible = true;
  }

  private awaken(): void {
    if (this.moved) return;
    this.moved = true;
    for (const m of this.still) m.visible = false;
    for (const m of this.posed) m.visible = true;
  }

  /** Each lamp belongs to the baked light hanging just under it. */
  private wire(): void {
    for (const p of this.parts) {
      if (p.spec.stuff !== 'lamp' || !p.lit) continue;
      let best: BakedLight | null = null, near = 5;
      for (const l of this.lights) {
        const drop = p.c.y - l.position.y, d = Math.hypot(p.c.x - l.position.x, p.c.z - l.position.z);
        // A desk lamp's light is a little above it, close by.
        if ((drop > 0.2 ? drop < 2.2 : drop > -0.5 && d < 1.6) && d < near) { near = d; best = l; }
      }
      if (!best) continue;
      const known = this.lamps.find(l => l.light === best);
      if (known) known.parts.push(p);
      else this.lamps.push({ light: best, full: best.intensity, parts: [p] });
    }
  }

  /** The baked lights at the strength of what still burns, then one bake for all of it. */
  private dim(): void {
    this.dimAt = -1;
    let changed = false;
    for (const l of this.lamps) {
      const on = l.parts.filter(p => p.state <= S.Open).length / l.parts.length, now = l.full * Math.max(FurnitureTuning.ember, on);
      if (l.light.intensity === now) continue;
      l.light.intensity = now;
      changed = true;
    }
    if (changed) void this.ctx.render.relight?.()?.catch(() => { /* The old light stays. */ });
  }

  /** After the nav sample: what hangs on a wall or a ceiling gets something for a round to find. */
  attach(): void {
    this.wire();
    for (const item of this.items) {
      const under = this.under(item.anchor, item);
      if (under) this.resting.set(under, [...(this.resting.get(under) ?? []), item]);
      if (!item.thin || item.whole.length) continue;
      const box = new THREE.Box3();
      _q.copy(item.q).invert();
      for (const p of item.parts) {
        _v.subVectors(p.c, item.mid).applyQuaternion(_q);
        box.expandByPoint(_w.copy(_v).add(p.half)).expandByPoint(_v.sub(p.half));
      }
      if (item.skin) box.max.z = Math.max(box.max.z, _v.subVectors(item.anchor, item.mid).applyQuaternion(_q).z + item.skin + 0.01);
      box.getCenter(_v).applyQuaternion(item.q).add(item.mid);
      box.getSize(_h).multiplyScalar(0.5);
      const c = this.ctx.physics.addStaticBox(_v, _h.max(_w.set(0.015, 0.015, 0.015)), item.q, item.parts[0]!.def.surface);
      c.setCollisionGroups(solidity(item));
      item.whole.push(c);
      this.byCollider.set(c.handle, item);
    }
  }

  owns(collider: RAPIER.Collider | null): boolean {
    return !!collider && this.byCollider.has(collider.handle);
  }

  /** What a round meets at that point of that collider: the finish of the part there. */
  impactAt(collider: RAPIER.Collider, at: THREE.Vector3): ImpactSurface | null {
    const part = this.partAt(collider, at);
    return part ? part.def.impact : null;
  }

  private partAt(collider: RAPIER.Collider, at: THREE.Vector3 | undefined, from?: THREE.Vector3): Part | null {
    const o = this.byCollider.get(collider.handle);
    if (!o) return null;
    if (!('parts' in o)) return o;
    if (!at) return o.parts[0]!;
    // The item's one box is bigger than its parts: follow the round on to the first part it meets, or take the nearest.
    if (from) _d.subVectors(at, from).normalize();
    let best: Part | null = null, least = Infinity;
    _q.copy(o.q).invert();
    for (const p of o.parts) {
      if (p.state > S.Open) continue;
      _v.subVectors(at, p.c).applyQuaternion(_q);
      _h.copy(p.half);
      let d = Math.hypot(Math.max(0, Math.abs(_v.x) - _h.x), Math.max(0, Math.abs(_v.y) - _h.y), Math.max(0, Math.abs(_v.z) - _h.z)) + 1;
      if (from) {
        _w.copy(_d).applyQuaternion(_q);
        let t0 = -0.02, t1 = 2;
        for (let a = 0; a < 3; a++) {
          const e = _v.getComponent(a), f = _w.getComponent(a), h = _h.getComponent(a);
          if (Math.abs(f) < 1e-6) { if (Math.abs(e) > h) t1 = -1; continue; }
          t0 = Math.max(t0, Math.min((-h - e) / f, (h - e) / f));
          t1 = Math.min(t1, Math.max((-h - e) / f, (h - e) / f));
        }
        if (t1 >= t0) d = Math.min(1, Math.max(0, t0) / 2);
      }
      if (d < least) { least = d; best = p; }
    }
    return best;
  }

  /** A round, a blade or a flame. True if it was furniture. */
  hit(collider: RAPIER.Collider | null, amount: number, source: string, at?: THREE.Vector3): boolean {
    if (!collider || !this.owns(collider)) return false;
    const from = this.ctx.player?.position instanceof THREE.Vector3 ? _k.copy(this.ctx.player.position).setY(this.ctx.player.position.y + 0.7) : undefined;
    const part = this.partAt(collider, at, from);
    if (!part) return true;
    if (this.net?.guest) this.net.hit('f', part.id, amount, source, at ?? part.p);
    this.strike(part, this.flamed(part, amount, source), at ?? part.p, from);
    return true;
  }

  /** A round flew from `from` along `dir`: the shrubs on its way lose leaves. Nothing solid stands for them. The host breaks them. */
  rustle(from: THREE.Vector3, dir: THREE.Vector3, length: number, damage: number): void {
    for (const p of this.shrubs) {
      if (p.state !== S.Whole) continue;
      const along = Math.max(0, Math.min(length, _v.subVectors(p.c, from).dot(dir)));
      if (_v.copy(from).addScaledVector(dir, along).distanceToSquared(p.c) > (p.half.x * 0.8) ** 2 || Math.abs(_v.y - p.c.y) > p.half.y) continue;
      if (this.net?.guest) this.ctx.fx.paper?.(_v, dir, 6, 'leaf', SHRUB, 0.3);
      else this.hurt(p, damage, _p1.copy(_v), _k.copy(dir).multiplyScalar(2).clone());
    }
  }

  /** Co-op host: a guest's hit on part `id`. */
  hitById(id: number, amount: number, from: THREE.Vector3, at?: THREE.Vector3, source = ''): void {
    const part = this.parts[id];
    if (part) this.strike(part, this.flamed(part, amount, source), at ?? part.p, from);
  }

  /** A flame on something that burns lights it, and does little else. Returns what is left of it as a blow. */
  private flamed(p: Part, amount: number, source: string): number {
    const fuel = FUELS[p.spec.stuff];
    if (!fuel || !source || classifyDamageSource(source) !== 'fire') return amount;
    if (p.state !== S.Gone) this.fires.heat(p, fuel, amount * 0.05);
    return amount * FurnitureTuning.flame;
  }

  /** Radiant heat: what burns warms until it catches, and a sprinkler above it goes off by itself. */
  heat(center: THREE.Vector3, radius: number, energy: number): void {
    if (this.net?.guest || energy <= 0 || radius <= 0) return;
    for (const h of this.heads) {
      const up = h.p.c.y - center.y;
      if (up < 0 || up > 4.6 || (h.p.c.x - center.x) ** 2 + (h.p.c.z - center.z) ** 2 > WaterTuning.rain ** 2) continue;
      const since = this.time - h.at;
      h.at = this.time;
      // It takes heat only so fast: a flamethrower held under it needs three seconds, like any big fire.
      h.room = Math.min(0.8, h.room + since * FurnitureTuning.tripRate);
      const gain = Math.min(h.room, energy);
      h.room -= gain;
      h.heat = Math.max(0, h.heat - since * FurnitureTuning.tripCool) + gain;
      if (h.heat < FurnitureTuning.trip || this.time - h.ran < FurnitureTuning.tripRest) continue;
      h.heat = 0;
      this.leak(h.p, undefined, undefined, true);
    }
    for (const item of this.items) {
      if (item.mid.distanceToSquared(center) > (radius + item.reach) ** 2) continue;
      for (const p of item.parts) {
        const fuel = FUELS[p.spec.stuff];
        if (!fuel || p.state === S.Gone || p.char >= 1) continue;
        _v.subVectors(center, p.p).applyQuaternion(_q.copy(p.q).invert());
        const d = Math.hypot(Math.max(0, Math.abs(_v.x) - p.half.x), Math.max(0, Math.abs(_v.y) - p.half.y), Math.max(0, Math.abs(_v.z) - p.half.z));
        if (d < radius) this.fires.heat(p, fuel, energy * (1 - d / radius) ** 2);
      }
    }
  }

  /** Its own colours, burnt `k` of the way: in patches, brown first and then black. */
  private blacken(p: Part, k: number): void {
    p.char = Math.max(p.char, k);
    for (const run of this.runs.get(p.id) ?? []) {
      const c = run.colour.array as Uint8Array;
      run.clean ??= c.slice(run.from * 4, run.to * 4);
      for (let v = run.from; v < run.to; v++) {
        const far = Math.min(1, Math.max(0, p.char * 1.7 - 0.7 * chance(p.id, v)));
        const o = (v - run.from) * 4, keep = 1 - far * 0.94;
        c[v * 4] = run.clean[o]! * keep;
        c[v * 4 + 1] = run.clean[o + 1]! * keep * (1 - far * 0.2);
        c[v * 4 + 2] = run.clean[o + 2]! * keep * (1 - far * 0.3);
      }
      run.colour.addUpdateRange(run.from * 4, (run.to - run.from) * 4);
      run.colour.needsUpdate = true;
    }
  }

  /** As it was made. */
  private clean(p: Part): void {
    if (!p.char) return;
    p.char = 0;
    for (const run of this.runs.get(p.id) ?? []) {
      if (!run.clean) continue;
      (run.colour.array as Uint8Array).set(run.clean, run.from * 4);
      run.colour.addUpdateRange(run.from * 4, (run.to - run.from) * 4);
      run.colour.needsUpdate = true;
    }
  }

  /** Burnt through: paper, cloth and leaves are ash, a board drops in black pieces. */
  private burntOut(p: Part): void {
    this.blacken(p, 1);
    const ash = p.spec.stuff === 'paper' || p.spec.stuff === 'cloth' || p.spec.stuff === 'shrub';
    if (ash) this.ctx.fx.ashFlakes?.(p.p, 0.6, 0.8);
    this.ctx.fx.smokeWisp?.(p.p, 1.1, 0.7);
    if (p.state <= S.Hung) this.off(p, _w.set(0, 0.2, 0).clone(), S.Gone);
    else if (ash) {
      // Already on the floor.
      if (p.state === S.Loose) this.lie(p);
      p.state = S.Gone;
      this.pose(p);
      this.tell(p);
    }
  }

  private strike(part: Part, amount: number, at: THREE.Vector3, from?: THREE.Vector3): void {
    this.stats.hits++;
    const dir = new THREE.Vector3();
    if (from) dir.subVectors(at, from).normalize();
    // `at` may be a scratch or the part's own place, and what follows moves both.
    const point = _p1.copy(at);
    const push = dir.multiplyScalar(Math.min(5.5, 1.4 + amount * 0.035)).clone();
    push.y += 0.9;
    this.hurt(part, amount, point, push);
    for (const p of part.item.parts) {
      if (p === part || !p.spec.light || p.state !== S.Whole) continue;
      if (this.away(p, point) < FurnitureTuning.splash) this.hurt(p, amount * 0.7, point, push);
    }
  }

  /** Metres from a point to a part at home. */
  private away(p: Part, at: THREE.Vector3): number {
    _v.subVectors(at, p.c).applyQuaternion(_q.copy(p.item.q).invert());
    return Math.hypot(Math.max(0, Math.abs(_v.x) - p.half.x), Math.max(0, Math.abs(_v.y) - p.half.y), Math.max(0, Math.abs(_v.z) - p.half.z));
  }

  private hurt(p: Part, amount: number, at: THREE.Vector3, push: THREE.Vector3, blast = false): void {
    if (p.state > S.Hung || amount <= 0 || p.item.keeper?.struck(p, amount, at, push, blast)) return;
    if (p.spec.leak) this.leak(p, blast ? undefined : at, blast ? undefined : push);
    if (p.spec.sway) this.clatter(p, amount);
    p.hp -= amount;
    if (p.hp <= 0) return this.off(p, push, blast || p.def.shatter === 0 ? S.Loose : S.Gone);
    if (p.spec.opens && p.state === S.Whole && p.hp < health(p) * 0.75) this.spring(p);
    if (p.spec.stuff === 'metal' && !p.spec.leak && !p.spec.sway && p.half.x * p.half.y * p.half.z < 0.02 && p.state === S.Whole) this.jolt(p, at, amount);
    // A round through a full drawer or a ream pulls a sheet or two after it.
    if (p.spec.paper) this.spill(p, 3);
    if (p.spec.stuff === 'cloth') this.ctx.fx.paper?.(at, push, 5, 'tuft');
    if (p.spec.stuff === 'shrub') this.ctx.fx.paper?.(at, push, 8, 'leaf', SHRUB, 0.3);
  }

  /** Water runs out of `p`, at the hole if this game knows where. */
  private leak(p: Part, at?: THREE.Vector3, push?: THREE.Vector3, long = false): void {
    if (p.state > S.Open) return;
    const head = p.spec.leak === 'sprinkler';
    let l = this.leaks.find(o => o.p === p);
    const fresh = !l;
    if (!l) {
      if (this.leaks.length >= FurnitureTuning.leaks) this.dry(0);
      l = { p, at: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), since: 0, due: 0, loop: null, long, wet: null };
      this.leaks.push(l);
      this.ctx.audio.play('steam_burst', { position: p.p, pitch: 1.7, volume: 0.35, pitchJitter: 0.1 });
    }
    l.at.copy(p.c);
    if (head || !at) l.at.y -= p.half.y;
    else {
      // Out of the side that was hit, back at the shooter and a little up: that is where the hole is.
      l.at.copy(at);
      l.dir.copy(push!).setY(0).negate().normalize().setY(0.25).normalize();
    }
    l.since = this.time;
    l.long ||= long;
    const seconds = (l.long ? FurnitureTuning.rainFor : FurnitureTuning.leakFor) - 1, wet = this.wet;
    if (l.wet) wet?.extend(l.wet, 0);
    l.wet = (head ? wet?.add('rain', l.at, WaterTuning.rain, seconds)
      : wet?.add('jet', l.at, WaterTuning.jet, seconds, l.at.x + l.dir.x * WaterTuning.throw, l.at.z + l.dir.z * WaterTuning.throw)) ?? null;
    if (head) for (const h of this.heads) if (h.p === p) h.ran = this.time;
    // `WP`'s sizzle, pitched up, is water under pressure.
    l.loop ??= this.ctx.audio.startLoop?.('wp_sizzle_loop', { position: l.at, pitch: head ? 1.25 : 1.5, volume: 0.8, fadeIn: 0.08 }) ?? null;
    const first = p.state === S.Whole;
    if (first) this.mark(p, S.Open);
    // One that ran dry and goes again is news too.
    if (first || fresh) this.tell(p);
  }

  private get wet(): WaterField | undefined {
    return (this.ctx.world?.objects as { wet?: WaterField } | undefined)?.wet;
  }

  private dry(i: number): void {
    const { loop, wet } = this.leaks[i]!;
    loop?.stop(0.6);
    if (wet) this.wet?.extend(wet, 0);
    this.leaks.splice(i, 1);
  }

  private pour(dt: number): void {
    // Many at once thin out alike, and the far ones more.
    const thin = Math.min(1, 5 / Math.max(1, this.leaks.length)), cam = this.ctx.render?.camera?.position;
    for (let i = this.leaks.length - 1; i >= 0; i--) {
      const l = this.leaks[i]!, age = this.time - l.since, head = l.p.spec.leak === 'sprinkler';
      const all = l.long ? FurnitureTuning.rainFor : FurnitureTuning.leakFor, full = l.long ? FurnitureTuning.rainFull : FurnitureTuning.leakFull;
      const k = Math.min(1, (all - age) / (all - full));
      if (k <= 0 || l.p.state > S.Open) { this.dry(i); continue; }
      const far = cam ? l.at.distanceToSquared(cam) : 0;
      l.due += dt * (head ? 300 : 230) * (0.25 + 0.75 * k) * thin * (far > 2500 ? 0 : far > 400 ? 0.4 : 1);
      const n = Math.min(26, Math.floor(l.due));
      l.due -= Math.floor(l.due);
      this.ctx.fx.water?.(l.at, l.dir, n, (head ? 2.8 : 5.2) * (0.35 + 0.65 * k), head);
      if (k < 1) l.loop?.setVolume(0.8 * k, 0.1);
    }
  }

  /** A blind knocked: it swings off its top edge and slaps back until it is still. */
  private clatter(p: Part, amount: number): void {
    if (p.state !== S.Whole) return;
    const hard = Math.min(1, 0.35 + amount / 90), s = this.swayOf(p);
    s.hard = Math.max(hard, s.hard * 0.7);
    s.since = this.time;
    this.mark(p, S.Whole);
    this.ctx.audio.play('metal_clang', { position: p.p, pitch: 2.4, volume: 0.28, pitchJitter: 0.2 });
  }

  private swayOf(p: Part): Sway {
    let s = this.swaying.find(o => o.p === p);
    if (!s) this.swaying.push(s = { p, since: this.time, hard: 0, angle: 0, speed: 0, touched: false, open: false });
    return s;
  }

  /**
   * Bodies in the blinds: each is thrown aside the way the body goes and swings back behind it. Nothing here holds anyone, so in co-op
   * every game moves its own from the bodies it sees.
   */
  private brush(): void {
    if (!this.hanging.length) return;
    for (const s of this.swaying) s.touched = false;
    const { player, enemies } = this.ctx, remotes = this.net?.remotes, alive = enemies?.alive;
    if (player?.alive && player.position instanceof THREE.Vector3) this.brushed(player.position, player.velocity);
    if (remotes) for (const r of remotes.values()) if (r.char.root.visible) this.brushed(r.char.root.position);
    if (alive) for (let i = 0; i < alive.length; i++) this.brushed(alive[i]!.position, alive[i]!.velocity);
  }

  private brushed(at: THREE.Vector3, v?: THREE.Vector3): void {
    for (const p of this.hanging) {
      // Its feet under the head rail and its head over the slats' foot.
      if (p.state !== S.Whole || at.y > p.c.y + p.half.y || at.y + 1.8 < p.c.y - p.half.y) continue;
      if (Math.abs(at.x - p.c.x) > 2 || Math.abs(at.z - p.c.z) > 2) continue;
      _v.subVectors(at, p.c).applyQuaternion(_q.copy(p.item.q).invert());
      const side = _v.z;
      if (Math.abs(_v.x) > p.half.x + 0.3 || Math.abs(side) > 0.45) continue;
      // One whose speed is not known pushes it away from the side it is on.
      const into = v ? _w.copy(v).applyQuaternion(_q).z : side > 0 ? -4 : 4;
      if (Math.abs(into) < 0.6) continue;
      const { speed, far } = FurnitureTuning.brush, still = !this.swaying.some(o => o.p === p);
      if (still) this.clatter(p, 20);
      const s = this.swayOf(p);
      // The middle of a body is only ever past the slats when the pane behind them has gone. Until then they lie on it.
      if (side <= 0.05) s.open = true;
      if (into < 0 && !s.open) continue;
      s.touched = true;
      s.speed = THREE.MathUtils.clamp(into / (2 * p.half.y), -speed, speed) * (1 - Math.min(1, Math.abs(s.angle) / far));
    }
  }

  private sway(i: number, dt: number): void {
    const s = this.swaying[i]!, { p, since, hard } = s, age = this.time - since, { spring, damp, far } = FurnitureTuning.brush;
    if (s.angle || s.speed) {
      for (let t = dt; t > 1e-6; t -= 1 / 60) {
        const h = Math.min(t, 1 / 60);
        if (!s.touched) s.speed += (-s.angle * spring - s.speed * damp) * h;
        s.angle = THREE.MathUtils.clamp(s.angle + s.speed * h, -far, far);
        if (s.angle < 0 && !s.open) { s.angle = 0; s.speed *= -0.35; }
      }
      if (Math.abs(s.angle) < 0.004 && Math.abs(s.speed) < 0.03) s.angle = s.speed = 0;
    }
    const done = (age > FurnitureTuning.clatter && !s.angle && !s.speed && !s.touched) || p.state !== S.Whole;
    if (done) this.swaying.splice(i, 1);
    if (p.state !== S.Whole) return;
    const fade = done || age > FurnitureTuning.clatter ? 0 : hard * Math.exp(-age * 1.7);
    // Into the room and never through the glass behind it; the slats rattle askew on their cords.
    _q2.setFromEuler(_e.set(-Math.abs(Math.sin(age * 5.5)) * 0.4 * fade * (s.angle < 0 ? -1 : 1) - s.angle, 0, Math.sin(age * 13 + p.id) * 0.035 * fade));
    p.q.copy(p.item.q).multiply(_q2);
    this.turnAbout(p, p.spec.sway!);
    this.pose(p);
  }

  /** Puts a part where its turn `q` leaves it when it hangs from `at`, a point in the item's frame. */
  private turnAbout(p: Part, at: readonly [number, number, number]): void {
    const m = this.set!.items[p.item.id]!.m;
    _w.set(...at).applyQuaternion(p.item.q).add(_d.set(m[3]!, m[7]!, m[11]!));
    p.p.copy(p.c).sub(_w).applyQuaternion(_q.copy(p.q).multiply(_q2.copy(p.item.q).invert())).add(_w);
  }

  /** Sheet metal gives: the panel sits a little crooked from then on. */
  private jolt(p: Part, at: THREE.Vector3, amount: number): void {
    _v.subVectors(at, p.c).normalize();
    _w.set(_v.y, -_v.x, _v.z * 0.5).normalize();
    p.q.premultiply(_q.setFromAxisAngle(_w, Math.min(0.03, amount * 0.0006) * (chance(p.id, p.hp) < 0.5 ? -1 : 1)));
    this.mark(p, S.Whole);
    this.pose(p);
  }

  /** A drawer or a door springs out, and what was in it flies. */
  private spring(p: Part): void {
    this.mark(p, S.Open);
    p.since = this.time;
    this.swinging.push(p);
    this.spill(p, p.spec.paper ?? 0);
    this.ctx.audio.play('metal_clang', { position: p.p, pitch: 1.7, volume: 0.5, pitchJitter: 0.1 });
    this.tell(p);
  }

  private spill(p: Part, sheets: number): void {
    if (sheets <= 0) return;
    _w.set(0, 0.6, 1.3).applyQuaternion(p.item.q);
    this.ctx.fx.paper?.(p.p, _w, sheets, 'sheet');
  }

  private mark(p: Part, s: S): void {
    if (p.spec.stuff === 'lamp' && this.dimAt < 0) this.dimAt = this.time + FurnitureTuning.relight;
    p.state = s;
    this.awaken();
  }

  private tell(p: Part): void {
    if (!this.net) return;
    if (!this.net.guest) this.net.parted?.(this.code(p));
    else if (!this.quiet) this.net.guessed('f', p.id);
  }

  /** A part's number and what became of it, in one integer for the wire. */
  private code(p: Part): number {
    return p.id * MODES + (p.state === S.Open ? 0 : p.state === S.Hung ? 1 : p.state === S.Gone ? 3 : 2);
  }

  /** A part comes away, and with it whatever it held up. */
  private off(p: Part, push: THREE.Vector3, how: S.Loose | S.Gone): void {
    if (p.state > S.Hung) return;
    // Glass out of its fitting is dark and in pieces, never a glowing sheet on the floor.
    if (p.def.brittle && p.lit) how = S.Gone;
    const first = p.state !== S.Hung;
    p.hp = 0;
    this.split(p.item);
    this.uncollide(p);
    this.stats.off++;
    if (first && p.spec.hang && chance(p.id, 3) < 0.6) {
      p.hp = health(p);
      this.mark(p, S.Hung);
      p.since = this.time;
      this.swinging.push(p);
    } else if (how === S.Gone) {
      this.mark(p, S.Gone);
      this.unswing(p);
      this.break(p, push);
      this.pose(p);
    } else {
      this.mark(p, S.Loose);
      this.unswing(p);
      this.voice(p);
      this.launch(p, push);
    }
    this.spill(p, p.spec.paper ?? 0);
    if (p.spec.stuff === 'cloth') this.ctx.fx.paper?.(p.p, push, 14, 'tuft');
    if (p.spec.stuff === 'shrub') this.ctx.fx.paper?.(p.p, push, 26, 'leaf', SHRUB, 0.45);
    if (p.spec.stuff === 'stone' && p.item.parts.some(o => o.spec.stuff === 'soil')) this.earth(p, push);
    this.tell(p);
    this.onGone?.(p);
    p.item.keeper?.lost(p);
    for (const item of this.resting.get(p) ?? []) this.fall(item);
    for (const a of p.above) {
      if (a.state > S.Hung || a.on.reduce((n, o) => n + (o.state <= S.Open ? 1 : 0), 0) >= (a.spec.need ?? 1)) continue;
      // It drops, with just enough of a nudge not to fall like a lift.
      _v.set((chance(a.id, 1) - 0.5) * 0.9, 0, (chance(a.id, 2) - 0.5) * 0.9);
      this.off(a, _v.addScaledVector(push, 0.12).clone(), S.Loose);
    }
  }

  /** A planter's wall has gone: the earth behind it runs out through the gap. */
  private earth(p: Part, push: THREE.Vector3): void {
    this.ctx.fx.chips(p.p, STUFF.soil.chip, 10);
    this.ctx.fx.dust?.(p.p, _w.set(0, 1, 0), 0.8);
    for (let i = 0; i < 6; i++) {
      const s = 0.05 + 0.07 * chance(p.id, i + 70);
      _v.set((chance(p.id, i + 71) * 2 - 1) * p.half.x, (chance(p.id, i + 72) - 0.5) * p.half.y, (chance(p.id, i + 73) * 2 - 1) * p.half.z).add(p.c);
      _w.set((chance(p.id, i + 74) - 0.5) * 2 - push.x * 0.3, 0.4 + chance(p.id, i + 75), (chance(p.id, i + 76) - 0.5) * 2 - push.z * 0.3);
      this.debris.throw('dirt', _v, _q2.setFromEuler(_e.set(i, i * 2, 0)), _h.set(s, s * 0.6, s * 0.8), _w, 30, [0.07, 0.043, 0.025]);
    }
  }

  private unswing(p: Part): void {
    const i = this.swinging.indexOf(p);
    if (i >= 0) this.swinging.splice(i, 1);
  }

  private voice(p: Part): void {
    this.ctx.audio.play(p.def.sound, { position: p.p, pitch: p.def.pitch, volume: 0.6, pitchJitter: 0.12 });
  }

  /** Shot to nothing: splinters, shards, stuffing. */
  private break(p: Part, push: THREE.Vector3): void {
    const { fx } = this.ctx, d = p.def;
    this.voice(p);
    // Burnt through it crumbles: no bright chips.
    if (p.char < 0.5) fx.chips(p.p, d.chip, 8);
    if (p.lit || p.spec.stuff === 'electronics') {
      fx.sparks(p.p, _w.set(push.x, p.lit ? -0.6 : 0.2, push.z).normalize(), 12, 0xffd9a0);
      if (!this.quiet || p.spec.stuff === 'electronics') this.ctx.render?.lights?.flash(p.p, 0xcfe6ff, 16, 5, 0.16);
    }
    const half = [p.half.x, p.half.y, p.half.z], order = [0, 1, 2].sort((a, b) => half[b]! - half[a]!);
    const size = half[order[0]!]!, wide = half[order[1]!]!;
    const n = size < 0.09 ? Math.min(2, d.shatter) : Math.min(8, d.shatter + Math.floor(size * wide * 8));
    // Splinters are flat and long: their length along the part's longest side, their face on its broadest.
    const x = AXES[order[0]!]!, z = AXES[order[2]!]!;
    _q2.setFromRotationMatrix(_m.makeBasis(x, _d.crossVectors(z, x), z)).premultiply(p.q);
    for (let i = 0; i < n; i++) {
      // Along the part, so the pieces start where it was.
      _v.set((chance(p.id, i) * 2 - 1) * p.half.x, (chance(p.id, i + 9) * 2 - 1) * p.half.y, (chance(p.id, i + 5) * 2 - 1) * p.half.z).multiplyScalar(0.7).applyQuaternion(p.q).add(p.p);
      const l = Math.min(0.34, size * (0.35 + 0.4 * chance(p.id, i + 20)));
      _h.set(Math.max(0.012, l), Math.max(0.009, Math.min(l * (0.2 + 0.25 * chance(p.id, i + 25)), wide)), Math.min(0.018, Math.max(0.006, half[order[2]!]!)));
      _w.copy(push).multiplyScalar(0.35 + 0.5 * chance(p.id, i + 30));
      _w.x += (chance(p.id, i + 40) - 0.5) * 2.4;
      _w.y += 0.6 + chance(p.id, i + 50) * 1.6;
      _w.z += (chance(p.id, i + 60) - 0.5) * 2.4;
      this.debris.throw(d.debris, _v, _q2, _h, _w, 9, p.char ? [p.tint[0] * (1 - p.char * 0.93), p.tint[1] * (1 - p.char * 0.94), p.tint[2] * (1 - p.char * 0.95)] : p.tint);
    }
  }

  /** The item's one box gives way to a collider on each big part still standing. */
  private split(item: Item): void {
    if (item.split || item.oneBox) return;
    item.split = true;
    this.stats.items++;
    for (const c of item.whole) c.setCollisionGroups(0);
    for (const p of item.parts) if (p.spec.solid && p.state <= S.Open) {
      this.collide(p);
    }
  }

  private collide(p: Part): void {
    p.collider = this.ctx.physics.addStaticBox(p.c, _h.copy(p.half).max(_w.set(0.008, 0.008, 0.008)), p.item.q, p.def.surface);
    p.collider.setCollisionGroups(solidity(p.item));
    this.byCollider.set(p.collider.handle, p);
  }

  private uncollide(p: Part): void {
    if (!p.collider) return;
    this.byCollider.delete(p.collider.handle);
    this.ctx.physics.world.removeCollider(p.collider, false);
    p.collider = null;
  }

  private get cap(): number {
    return FurnitureTuning.bodies[(this.ctx.render as { qualityLevel?: number } | undefined)?.qualityLevel ?? 3] ?? 48;
  }

  private launch(p: Part, vel: THREE.Vector3): void {
    p.since = this.time;
    p.still = p.fallSpeed = 0;
    if (!this.loose.includes(p)) this.loose.push(p);
    if (this.stats.bodies >= this.cap) return this.glide(p, vel);
    const { R, world } = this.ctx.physics;
    const b = p.body = world.createRigidBody(R.RigidBodyDesc.dynamic().setTranslation(p.p.x, p.p.y, p.p.z).setRotation(p.q)
      .setLinvel(vel.x, vel.y, vel.z).setLinearDamping(0.25).setAngularDamping(0.7));
    const spin = 1.2 + Math.min(5, vel.length()) * 0.7;
    b.setAngvel({ x: (chance(p.id, 4) - 0.5) * spin * 2, y: (chance(p.id, 5) - 0.5) * spin, z: (chance(p.id, 6) - 0.5) * spin * 2 }, true);
    world.createCollider(R.ColliderDesc.cuboid(Math.max(0.012, p.half.x * 0.94), Math.max(0.012, p.half.y * 0.94), Math.max(0.012, p.half.z * 0.94))
      .setDensity(260).setFriction(0.75).setRestitution(0.12).setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)), b);
    this.stats.bodies++;
  }

  /** Where a part comes to lie from here: on what is below it, on its flattest side. */
  private rest(p: Part, vel: THREE.Vector3): { b: THREE.Vector3; qb: THREE.Quaternion } {
    const least = p.half.x <= p.half.y && p.half.x <= p.half.z ? 0 : p.half.y <= p.half.z ? 1 : 2;
    const flat = new THREE.Vector3().setComponent(least, 1).applyQuaternion(p.q);
    if (flat.y < 0) flat.negate();
    const qb = new THREE.Quaternion().setFromUnitVectors(flat, _w.set(0, 1, 0)).multiply(p.q).premultiply(_q2.setFromAxisAngle(_w, chance(p.id, 7) * 2 - 1));
    // From a little out into the room, clear of the wall's collider, which stands proud of what hangs on it; and no farther than the
    // next wall. A look down that began inside one would find the floor right there, in the air.
    const b = p.p.clone().add(_v.set(0, 0, 0.15).applyQuaternion(p.item.q)), way = _d.copy(vel).setY(0), far = way.length() * 0.35;
    if (far > 0.01) {
      const wall = this.ctx.physics.raycastInto(b, way.normalize(), far + 0.1, CG.World, _ray);
      b.addScaledVector(way, wall ? Math.max(0, _ray.distance - 0.1) : far);
    }
    const found = this.ctx.physics.raycastInto(_v.copy(b).setY(b.y + 0.05), DOWN, 30, CG.World, _ray);
    b.y = (found ? _ray.point.y : b.y - 30) + Math.max(0.006, p.half.getComponent(least));
    return { b, qb };
  }

  private glide(p: Part, vel: THREE.Vector3): void {
    this.stats.arcs++;
    const { b, qb } = this.rest(p, vel);
    p.arc = { a: p.p.clone(), b, qa: p.q.clone(), qb, time: Math.sqrt((2 * Math.max(0.02, p.p.y - b.y)) / FurnitureTuning.gravity) };
  }

  private lie(p: Part): void {
    if (p.body) {
      this.ctx.physics.world.removeRigidBody(p.body);
      p.body = null;
      this.stats.bodies--;
    }
    p.arc = null;
    p.state = S.Lying;
    const i = this.loose.indexOf(p);
    if (i >= 0) this.loose.splice(i, 1);
    this.pose(p);
  }

  /** Writes a part's bone: from where it was written to where it is. Gone parts shrink to a point. */
  private pose(p: Part): void {
    if (!this.bones) return;
    if (p.state === S.Gone) this.fires.forget(p);
    if (p.state === S.Gone) _m.makeScale(0, 0, 0).setPosition(p.c);
    else {
      _q.copy(p.q).multiply(_q2.copy(p.item.wq).invert());
      _v.copy(p.w).applyQuaternion(_q);
      _m.makeRotationFromQuaternion(_q).setPosition(p.p.x - _v.x, p.p.y - _v.y, p.p.z - _v.z);
    }
    this.bones.set(p.id, _m);
  }

  /** A blast: every part in reach takes its share, and what comes away flies out from the middle. `open` tells if a wall is between. */
  blast(center: THREE.Vector3, radius: number, amount: number, open: (at: THREE.Vector3) => boolean, wall: number): void {
    let thrown = 0;
    for (const item of this.items) {
      if (item.mid.distanceTo(center) > radius + item.reach) continue;
      const share = open(item.mid) ? 1 : wall;
      for (const p of item.parts) {
        const d = p.p.distanceTo(center);
        if (d > radius) continue;
        const k = 1 - d / radius;
        const push = new THREE.Vector3().subVectors(p.p, center).normalize().multiplyScalar(share * Math.min(11, 2 + amount * 0.05 * k));
        push.y += 1.5 * share + 2.2 * k;
        if (p.state === S.Lying) {
          if (share === 1 && k > 0.25 && thrown++ < FurnitureTuning.rethrow) { p.state = S.Loose; this.launch(p, push); }
          continue;
        }
        const dealt = amount * (0.4 + 0.6 * k) * share * (p.spec.blast ?? 1);
        if (item.keeper?.struck(p, dealt, center, push, true)) continue;
        // Close in, wood goes to splinters. Farther out it is torn off whole.
        if (p.state <= S.Hung && dealt >= p.hp) this.off(p, push, k > 0.6 && p.def.shatter && chance(p.id, 8) < 0.6 ? S.Gone : S.Loose);
        else this.hurt(p, dealt, center, push, true);
      }
    }
  }

  /** What holds these up has gone (world/carriers.ts): all of it comes down. */
  carried(): Carried[] {
    return this.items.map(item => ({ point: item.anchor.clone(), fall: () => this.fall(item) }));
  }

  private fall(item: Item, push?: THREE.Vector3): void {
    const was = this.quiet;
    this.quiet = true;
    for (const p of item.parts) {
      // Nothing is left to hang from.
      if (p.spec.hang && p.state < S.Hung) p.state = S.Hung;
      _v.set((chance(p.id, 1) - 0.5) * 0.8, -0.4, (chance(p.id, 2) - 0.5) * 0.8);
      if (push) _v.add(push);
      this.off(p, _v.clone(), S.Loose);
    }
    this.quiet = was;
  }

  /** Every item that stands in this box is gone, with no sound and nothing left of it. */
  clearOut(box: THREE.Box3): void {
    for (const item of this.items) {
      if (!box.containsPoint(item.anchor)) continue;
      this.split(item);
      for (const p of item.parts) {
        if (p.state === S.Gone) continue;
        if (p.body || p.arc || this.loose.includes(p)) this.lie(p);
        this.mark(p, S.Gone);
        p.hp = 0;
        this.unswing(p);
        this.uncollide(p);
        this.fires.forget(p);
        this.pose(p);
      }
      item.keeper?.lost(null);
    }
    this.bones?.flush();
  }

  /** What came down on a floor that has gone since, or on rubble that sank, falls on to what is there now. */
  private recheck(): void {
    for (let looked = 0, rays = 0; looked < 400 && rays < 32; looked++) {
      const p = this.parts[this.cursor = (this.cursor + 1) % this.parts.length]!;
      if (p.state !== S.Lying) continue;
      rays++;
      let h = 0;
      for (let i = 0; i < 3; i++) h += Math.abs(_v.set(0, 0, 0).setComponent(i, p.half.getComponent(i)).applyQuaternion(p.q).y);
      if (this.ctx.physics.raycastInto(p.p, DOWN, h + 0.3, CG.World, _ray)) continue;
      p.state = S.Loose;
      p.since = this.time;
      if (!this.loose.includes(p)) this.loose.push(p);
      this.glide(p, _w.set(0, 0, 0));
    }
  }

  /** The floor went in this box: what lay on it falls on. */
  drop(box: THREE.Box3): void {
    this.unrest = this.time + UNREST;
    for (const p of this.parts) if (p.state === S.Lying && box.distanceToPoint(p.p) < 0.5) {
      p.state = S.Loose;
      this.launch(p, _v.set(0, -0.3, 0));
    }
  }

  /** The part whose top a thing at `at` stands on, or the pane it is stuck to, if any. */
  under(at: THREE.Vector3, but?: Item): Part | null {
    for (const item of this.items) {
      if (item === but || item.mid.distanceToSquared(at) > (item.reach + 0.2) ** 2) continue;
      for (const p of item.parts) {
        if (!p.spec.solid) continue;
        _v.subVectors(at, p.c).applyQuaternion(_q.copy(item.q).invert());
        if (Math.abs(_v.x) <= p.half.x + 0.02 && Math.abs(_v.z) <= p.half.z + 0.02 && Math.abs(_v.y - p.half.y) < 0.06) return p;
        if (p.spec.stuff === 'glass' && Math.abs(_v.x) <= p.half.x + 0.08 && Math.abs(_v.y) <= p.half.y && Math.abs(_v.z) <= p.half.z + 0.08) return p;
      }
    }
    return null;
  }

  update(dt: number): void {
    this.time += dt;
    this.fires.remote = !!this.net?.guest;
    this.fires.update(dt);
    if (dt > 0) this.brush();
    if (!this.moved) return;
    if (this.dimAt >= 0 && this.time >= this.dimAt) this.dim();
    for (let i = this.swinging.length - 1; i >= 0; i--) this.swing(this.swinging[i]!, i);
    for (let i = this.swaying.length - 1; i >= 0; i--) this.sway(i, dt);
    this.pour(dt);
    if (this.time < this.unrest) this.recheck();
    for (let i = this.loose.length - 1; i >= 0; i--) {
      const p = this.loose[i]!;
      if (p.arc) {
        const t = Math.min(1, (this.time - p.since) / p.arc.time);
        p.p.lerpVectors(p.arc.a, p.arc.b, t).setY(p.arc.a.y + (p.arc.b.y - p.arc.a.y) * t * t);
        p.q.slerpQuaternions(p.arc.qa, p.arc.qb, t);
        if (t >= 1) { this.land(p, 4); if (p.state === S.Loose) this.lie(p); } else this.pose(p);
        continue;
      }
      const b = p.body!, t = b.translation(_t), r = b.rotation(_r), v = b.linvel(_lv);
      p.p.set(t.x, t.y, t.z);
      p.q.set(r.x, r.y, r.z, r.w);
      if (p.fallSpeed < -1.8 && v.y > p.fallSpeed * 0.4) this.land(p, -p.fallSpeed);
      if (p.state !== S.Loose) continue;
      p.fallSpeed = v.y;
      p.still = v.x * v.x + v.y * v.y + v.z * v.z < 0.05 ? p.still + dt : 0;
      if (p.still > FurnitureTuning.settle || this.time - p.since > FurnitureTuning.maxFlight || t.y < -20) this.lie(p);
      else this.pose(p);
    }
    this.bones?.flush();
  }

  private land(p: Part, speed: number): void {
    if (this.time >= this.nextThud) {
      this.nextThud = this.time + 0.05;
      this.ctx.audio.play(p.def.thud, { position: p.p, pitch: p.def.thudPitch, volume: Math.min(0.7, 0.15 + speed * 0.09), pitchJitter: 0.15 });
    }
    if (speed > 2.6 && p.half.x * p.half.z > 0.02) this.ctx.fx.dust?.(p.p, _w.set(0, 1, 0), 0.35);
    if (!p.def.brittle || speed < 2.2) return;
    this.lie(p);
    p.state = S.Gone;
    this.break(p, _w.set(0, 0.5, 0).clone());
    this.pose(p);
  }

  /** A sprung drawer slides out and rattles; what hangs swings on its last fixing until it is still. */
  private swing(p: Part, i: number): void {
    const age = this.time - p.since;
    if (p.state === S.Open) {
      const t = Math.min(1, age / 0.16), out = p.spec.opens! * (0.55 + 0.45 * chance(p.id, 11)) * (1 - (1 - t) ** 3);
      p.p.copy(_v.set(0, -out * 0.03, out).applyQuaternion(p.item.q)).add(p.c);
      if (t >= 1) this.swinging.splice(i, 1);
      return this.pose(p);
    }
    const h = p.spec.hang!;
    const angle = h.angle * (1 - Math.exp(-age * 1.1) * Math.cos(age * 5.2));
    _q2.setFromAxisAngle(_w.set(...h.axis), angle);
    p.q.copy(p.item.q).multiply(_q2);
    this.turnAbout(p, h.at);
    if (age > 4.5) this.swinging.splice(i, 1);
    this.pose(p);
  }

  // ---- co-op --------------------------------------------------------------------------------------------------

  /** Host: every part that is not whole. */
  state(): number[] {
    return [...this.parts.filter(p => p.state !== S.Whole).map(p => this.code(p)), ...this.fires.lit.map(l => l.thing.id * MODES + LIT)];
  }

  /** Guest: the host says this part went, seen now. */
  partById(code: number): void {
    const p = this.parts[Math.floor(code / MODES)], mode = code % MODES;
    if (!p) return;
    if (mode >= LIT) {
      const fuel = FUELS[p.spec.stuff];
      if (mode === OUT) this.fires.out(p, true);
      else if (fuel && p.state !== S.Gone) this.fires.ignite(p, fuel, p.char);
      return;
    }
    this.quiet = true;
    if (mode === 0) {
      if (p.spec.leak) { if (p.state <= S.Open && !this.leaks.some(l => l.p === p)) this.leak(p); }
      else if (p.state === S.Whole) this.spring(p);
    }
    else if (p.state <= S.Open || (p.state === S.Hung && mode > 1)) {
      // The host has rolled whether it hangs: past that it is off.
      if (mode > 1 && p.spec.hang) p.state = S.Hung;
      this.off(p, _v.set((chance(p.id, 1) - 0.5) * 2, 1, (chance(p.id, 2) - 0.5) * 2).clone(), mode === 3 ? S.Gone : S.Loose);
    }
    this.quiet = false;
  }

  /** Guest: the furniture as the host has it, without a sound. What this game broke alone stands again. */
  adopt(all: readonly number[]): void {
    const codes = all.filter(c => c % MODES < LIT), lit = new Set(all.filter(c => c % MODES === LIT).map(c => Math.floor(c / MODES)));
    for (const l of [...this.fires.lit]) if (!lit.has(l.thing.id)) this.fires.forget(l.thing);
    for (const id of lit) this.partById(id * MODES + LIT);
    const want = new Map(codes.map(c => [Math.floor(c / MODES), c % MODES]));
    for (const p of this.parts) {
      const mode = want.get(p.id);
      if (mode === undefined) { if (p.state !== S.Whole) this.restore(p); continue; }
      if (p.state !== S.Whole && (p.state === S.Open) === (mode === 0) && (p.state === S.Hung) === (mode === 1)) continue;
      if (p.state === S.Loose) this.lie(p);
      this.mark(p, mode === 0 ? S.Open : mode === 1 ? S.Hung : mode === 3 ? S.Gone : S.Lying);
      p.since = -100;
      if (mode === 0 && p.spec.leak) continue; // It ran dry before this game came.
      if (mode < 2) this.swinging.push(p);
      else {
        p.hp = 0;
        this.unswing(p);
      }
    }
    for (const item of this.items) {
      const broken = item.parts.some(p => p.state > S.Open);
      if (broken) this.split(item);
      else if (item.split) this.unsplit(item);
    }
    // Colliders first, so what lies on the floor finds the floor.
    for (const p of this.parts) if (p.state > S.Open) this.uncollide(p);
    (this.ctx.physics as { flushQueries?(): void }).flushQueries?.();
    for (const p of this.parts) if (want.has(p.id) && p.state >= S.Lying) {
      if (p.state === S.Lying && p.p.equals(p.c)) {
        const { b, qb } = this.rest(p, _w.set((chance(p.id, 1) - 0.5) * 2, 0, (chance(p.id, 2) - 0.5) * 2).clone());
        p.p.copy(b);
        p.q.copy(qb);
      }
      this.pose(p);
    }
    this.bones?.flush();
  }

  private restore(p: Part): void {
    if (p.body || p.arc || this.loose.includes(p)) this.lie(p);
    this.unswing(p);
    const s = this.swaying.findIndex(o => o.p === p), l = this.leaks.findIndex(o => o.p === p);
    if (s >= 0) this.swaying.splice(s, 1);
    if (l >= 0) this.dry(l);
    this.fires.forget(p);
    this.clean(p);
    p.state = S.Whole;
    if (p.spec.stuff === 'lamp' && this.dimAt < 0) this.dimAt = this.time;
    p.hp = health(p);
    p.p.copy(p.c);
    p.q.copy(p.item.q);
    this.pose(p);
    if (p.item.split && p.spec.solid && !p.collider) {
      this.collide(p);
    }
  }

  private unsplit(item: Item): void {
    item.split = false;
    for (const p of item.parts) this.uncollide(p);
    for (const c of item.whole) c.setCollisionGroups(solidity(item));
  }

  reset(): void {
    this.fires.reset();
    for (const h of this.heads) { h.heat = 0; h.ran = -Infinity; }
    for (const p of this.parts) {
      this.clean(p);
      // A jolted panel is whole and crooked, and so is a blind still swinging.
      if (p.state !== S.Whole || p.hp < health(p) || this.swaying.some(o => o.p === p)) this.restore(p);
    }
    for (const item of this.items) if (item.split) this.unsplit(item);
    this.bones?.flush();
    if (this.dimAt >= 0) this.dim();
    this.unrest = -1;
    this.moved = false;
    for (const m of [...this.still, ...this.leafStill]) m.visible = true;
    for (const m of [...this.posed, ...this.leafPosed]) m.visible = false;
  }

  dispose(): void {
    while (this.leaks.length) this.dry(0);
    this.root.removeFromParent();
    for (const m of [...this.still, ...this.leafStill]) (m as THREE.Mesh).geometry.dispose();
    this.bones?.dispose();
  }
}
