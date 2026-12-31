/**
 * Loose pieces of a body: meat, viscera, bone, and a burst head's kit (cranium, jaw, brain, eyes). Faceted and wet, drawn as instances so a dozen
 * gibbed enemies stay a handful of draw calls. They collide with the world only. Each has a real body while
 * it moves, then gives it back and stays as a still instance until its slot is needed.
 */
import * as THREE from 'three';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { Gore11 } from '../core/gore11';
import { Gore12 } from '../core/gore12';
import { DevFlags } from '../core/devflags';
import { placedPieces } from '../render/drawList';
import type { HeadImpact } from './headTrauma';
import { OrganDetail } from './organDetail';
import { Organ } from '../characters/anatomy/organId';
import { FacePart } from '../characters/anatomy/build';
import { FragmentSkin, type FragmentSurface } from './fragmentSkin';
import { intersectSection, openLoose, prepareLoose, reopenSection } from './organReopen';
import type { DamageInfo } from '../core/contracts';
import { coating, laminate } from './visorChips';
import { membrane } from './membrane';
import { OrganInertia } from './organInertia';
import { OrganContacts, type OrganPiece } from './organPressure';
import { OrganSqueeze } from './organSqueeze';
import { softDetail } from './organSurfaces';
import { bendShard, fragmentSurface, tearFragment } from './fragmentSurface';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import type { FlyingPiece } from './partingFilm';
import { supported } from './support';
import { groups } from '../physics/Physics';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { clamp, mulberry32, rand, TAU } from '../core/math';
import type { BloodField } from './blood';
import { ImpactTuning, type ImpactEvents } from './impacts';
import { buildFlesh, buildOrgans, buildRibcage, ORGANS, RIB_KINDS, type OrganKind, type RibKind } from './organs';
import { TrailTuning, type GibTrail, type Ribbon } from './trail';
import { burnTint, FireTuning } from './fire';
import { cookable } from './cooked';
import { BONE_CAPACITY, BONE_KINDS, buildBoneKit, type BoneKind } from './bonekit';

/** A piece cut from one archetype's own body at load and registered here (`ChunkField.register`): a slab of its trunk (slabs.ts), a part of a limb (`buildLimb` in torso.ts). */
export type CutKind = `slab:${string}` | `part:${string}`;
export type ChunkKind = 'meat' | 'viscera' | 'bone' | 'cranium' | 'jaw' | 'brain' | 'eye' | 'scrap' | OrganKind | RibKind | BoneKind | CutKind;

export const ChunkTuning = {
  /**
   * Slots per kind: the room each kind is given at load. A new piece reclaims the oldest in that kind. `share` is how
   * much of the room is in use, which the "Mess" setting writes: at Standard, half of it (meat 160, where it was 96).
   */
  capacity: {
    meat: 320, viscera: 96, bone: 128, cranium: 48, jaw: 32, brain: 32, eye: 32, scrap: 96,
    // Organs and the ribcage's six fragments: at Standard eight trunks' worth, the oldest given back first.
    lung: 32, liver: 20, heart: 20, stomach: 20, ribsUL: 24, ribsLL: 24, ribsUR: 24, ribsLR: 24, sternum: 24, spine: 24,
    // The long-bone shard kit (bonekit.ts).
    ...BONE_CAPACITY,
  } as Record<Exclude<ChunkKind, CutKind>, number>,
  /** Share of each kind's slots in use, 0..1 (`applyMess`): Low a fifth, Standard half, Everything all. */
  share: 0.5,
  /** Bodies alive at once across all kinds. Past this, new pieces take the oldest body's place. */
  maxBodies: 72,
  /**
   * Seconds after the last of its pieces was in the air that a kind of piece still casts a shadow. A piece lying on the
   * floor is a few centimetres high and its shadow is under it; drawing every kind twice for that was half of what loose
   * pieces cost (129 draws and 1.08 M triangles after 150 kills at Standard).
   */
  shadowFor: 1.5,
  /** Seconds at rest before the body is dropped. */
  settle: 0.35,
  /**
   * How long a still piece lies around before shrinking away. Infinity: it lies until its slot is needed, which is what
   * the "Mess" setting asks for at Standard and up. A still piece is one instance in a draw that happens anyway.
   */
  linger: Infinity,
  shrink: 0.8,
  restitution: 0.32,
  friction: 0.75,
  /** Speed lost in one step that counts as a wet impact. */
  impactSpeed: 3.5,
};

/**
 * Organs you notice (the gore update's O1). An organ is soft: it squashes on what it lands on and wobbles back on a spring
 * (`stiff`, `damp`: about four beats a second, three or four of them), sags a fifth flatter once it lies still, quivers
 * when something lands within `quiverReach` of it, is kicked along by a player who walks into it (`kickReach`), and
 * **bursts** when it is stepped on (`stepReach`, with the feet near its height) or shot: a splat on the floor, a puff of
 * blood and a few scraps. Bursting is how an organ leaves the world.
 */
export const OrganTuning = {
  stiff: 620,
  damp: 11,
  /** Squash a landing gives, as a share of height a m/s of speed lost; and the most it can be squashed or stretched. */
  perSpeed: 0.016,
  most: 0.5,
  sag: 0.2,
  sagSeconds: 0.5,
  quiverReach: 1.3,
  quiver: 2.2,
  kickReach: 0.5,
  stepReach: 0.2,
  /** Seconds before an organ can be kicked again, and a kick's speed against the player's. */
  kickEvery: 0.5,
  kick: 0.9,
};

/** A piece at least this big across, metres, trails blood as it flies: an organ, a rib fragment, a slab, a big lump of meat. */
const TRAIL_BULK = 0.05;
/** Seconds a flying piece of meat drips for, and its drops a second. */
const GIB_DRIP_FOR = 2.5;
const GIB_DRIPS = 3;

interface Chunk {
  generation: number;
  kind: ChunkKind;
  slot: number;
  body: RAPIER.RigidBody | null;
  size: number;
  /** How big it is to the floor: what it stains and how loud it lands. `size` for a lump, less for a thin head piece. */
  bulk: number;
  /** Non-uniform stretch, so instances of one shape do not look alike. */
  sx: number; sy: number; sz: number;
  born: number;
  bornFrame: number;
  /** World time this piece's current physics body started simulating (spawn, unsettle, or kick). */
  simAt: number;
  still: number;
  /** When it stopped, or -1 while moving. */
  restedAt: number;
  speed: number;
  splats: number;
  /** World time this piece may next be heard landing. */
  nextThud: number;
  inertia?: OrganInertia;
  detail?: OrganDetail;
  /** An organ's squash along the world's up, as a share of its height (negative: stretched), how fast that is changing, and how far it has sagged at rest, 0..1. */
  wob: number;
  wobV: number;
  sag: number;
  /** World time an organ may next be kicked. */
  kickAt: number;
  /** Flying on with no body of its own (over the cap, `ChunkField.ghost`): the floor it is falling to. */
  floorY: number;
  /** World time it may next leave a strand of blood in its path, and the ribbon a big piece trails (trail.ts). */
  trailAt: number;
  ribbon: Ribbon | null;
  /** Off a burnt body (`ChunkField.char` past the soot line): cooked through, so it trails, drips and stains nothing. */
  dry: boolean;
  /** Half extents of its collider, kept so that it can be given a body again (`rouse`). */
  hx: number; hy: number; hz: number;
  /** At rest on something that is not the world: a body, a heap. It falls again when that goes (`unsettle`). */
  perched: boolean;
  /** Put back on physics after it had come to rest: it has done its dripping and trailing. */
  roused: boolean;
  /** Whether Rapier CCD is currently enabled on `body` (turned off once speed drops below 4 m/s). */
  ccd: boolean;
  alive: boolean;
  /** Index inside `ChunkField.aliveList`, or -1 when retired. */
  aliveIdx: number;
  /** Index inside `ChunkField.aliveOrgans` (for organ kinds), or -1 when retired/non-organ. */
  organIdx: number;
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
  readonly v: THREE.Vector3;
}

/** A displaced icosahedron with flat facets, tinted darker in its dents. */
function lump(seed: number, detail: number, roughness: number, inner: number, outer: number, stretchY = 1): THREE.BufferGeometry {
  const rnd = mulberry32(seed);
  const base = new THREE.IcosahedronGeometry(1, detail);
  const pos = base.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color(inner);
  const b = new THREE.Color(outer);
  const c = new THREE.Color();
  // Vertices are unshared in a polyhedron, so displacement has to be keyed by position to stay closed.
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${pos.getX(i).toFixed(3)},${pos.getY(i).toFixed(3)},${pos.getZ(i).toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) seen.set(key, (k = rnd()));
    const r = 1 + (k - 0.5) * roughness;
    pos.setXYZ(i, pos.getX(i) * r, pos.getY(i) * r * stretchY, pos.getZ(i) * r);
    c.copy(a).lerp(b, Math.min(1, Math.max(0, k * 1.35 - 0.1)));
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  base.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  base.computeVertexNormals();
  return base;
}

/**
 * The pieces of a burst head, built for a head of radius 1 (y up, the face toward +z) and each moved to its own centre.
 * A cranium third is a curved shell, bloodied bone outside and dark red inside; a jaw half a quarter ring; a brain half
 * a lump with a flat dark face; an eye a ball. `at` is where the piece sits in the whole head, before its own turn `q`.
 */
interface KitPiece { kind: ChunkKind; at: THREE.Vector3; q: THREE.Quaternion }

/** Vertex colours from `pick(x, y, z, noise)`, with noise keyed by position so shared corners agree. */
function paint(g: THREE.BufferGeometry, seed: number, rough: number, pick: (x: number, y: number, z: number, k: number, out: THREE.Color) => void): void {
  const rnd = mulberry32(seed);
  const pos = g.getAttribute('position');
  const colors = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  const seen = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    let k = seen.get(key);
    if (k === undefined) seen.set(key, (k = rnd()));
    pick(x, y, z, k, c);
    const r = 1 + (k - 0.5) * rough;
    pos.setXYZ(i, x * r, y * r, z * r);
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

const BONE = new THREE.Color(0xdccbab);
const GORE = new THREE.Color(0x6a0808);
const RAW = new THREE.Color(0x8e1414);

/** Moves a piece to its own centre, so its body spins about the piece, and says where that centre was. */
function centred(g: THREE.BufferGeometry): { g: THREE.BufferGeometry; at: THREE.Vector3 } {
  g.computeBoundingBox();
  const at = g.boundingBox!.getCenter(new THREE.Vector3());
  g.translate(-at.x, -at.y, -at.z);
  g.computeVertexNormals();
  return { g, at };
}

function craniumThird(): { g: THREE.BufferGeometry; at: THREE.Vector3 } {
  const cols = 11, rows = 10, stride = cols + 1;
  const wall = (r: number) => {
    const g = new THREE.SphereGeometry(r, cols, rows, 0, TAU / 3, 0, 1.95);
    const p = g.getAttribute('position');
    // The three rotated pieces share a fracture line. Warp both sides of
    // each wall together so a close side view sees a torn lip of real thickness.
    const random = mulberry32(86);
    for (let y = 1; y <= rows; y++) {
      const twist = (random() - 0.5) * 0.42;
      for (let x = 0; x <= cols; x++) {
        const edge = Math.min(x, cols - x);
        const phi = x * TAU / (3 * cols) + twist * (1 - edge / cols);
        const theta = y * 1.95 / rows + (random() - 0.5) * (y === rows ? 0.29 : 0.085);
        const side = r * Math.sin(theta);
        p.setXYZ(y * stride + x, -side * Math.cos(phi), r * Math.cos(theta), side * Math.sin(phi));
      }
    }
    return g;
  };
  const outer = wall(1);
  paint(outer, 17, 0.06, (_x, y, _z, k, c) =>
    c.copy(GORE).lerp(BONE, clamp(0.16 + y * 0.29 + (k - 0.52) * 0.92, 0, 0.83)));
  const inner = wall(0.84);
  const idx = inner.getIndex()!;
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    idx.setX(i, idx.getX(i + 2));
    idx.setX(i + 2, a);
  }
  paint(inner, 19, 0.06, (_x, _y, _z, k, c) => c.copy(GORE).lerp(RAW, k));
  const merged = mergeGeometries([outer, inner])!;
  const indices = Array.from(merged.getIndex()!.array);
  const n = outer.getAttribute('position').count;
  const bridge = (a: number, b: number) => indices.push(a, b, b + n, a, b + n, a + n);
  for (let y = 0; y < rows; y++) {
    bridge(y * stride, (y + 1) * stride);
    bridge((y + 1) * stride + cols, y * stride + cols);
  }
  for (let i = rows * stride; i < n - 1; i++) bridge(i, i + 1);
  merged.setIndex(indices);
  outer.dispose();
  inner.dispose();
  // Keep the original kit pivot (in head radii). The three physics boxes
  // and their launch impulses must not move as the broken edges change.
  const at = new THREE.Vector3(-0.2639165073633194, 0.31574422121047974, 0.5065612196922302);
  merged.translate(-at.x, -at.y, -at.z);
  merged.computeVertexNormals();
  return { g: merged, at };
}

function jawHalf(): { g: THREE.BufferGeometry; at: THREE.Vector3 } {
  const g = new THREE.TorusGeometry(0.58, 0.13, 4, 6, Math.PI / 2);
  // The ring from the hinge at +x round to the chin at +z, taller than it is thick.
  g.rotateX(Math.PI / 2);
  g.scale(1, 1.7, 1);
  paint(g, 23, 0.12, (x, _y, z, k, c) => c.copy(BONE).lerp(GORE, clamp((Math.min(x, z) < 0.12 ? 0.5 : 0) + (k - 0.5), 0, 0.8)));
  g.translate(0, -0.55, 0.08);
  return centred(g);
}

function brainHalf(): { g: THREE.BufferGeometry; at: THREE.Vector3 } {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const pos = g.getAttribute('position');
  // Cut at the midline: the left half folds flat onto it, and that face is the dark inside.
  for (let i = 0; i < pos.count; i++) pos.setX(i, Math.max(0, pos.getX(i)));
  paint(g, 31, 0.22, (x, _y, _z, k, c) => {
    if (x < 0.02) c.set(0x5c1018).lerp(RAW, k * 0.5);
    else c.set(0xb05a62).lerp(new THREE.Color(0xe8a3a8), k);
  });
  g.scale(0.36, 0.5, 0.72);
  g.translate(0.02, 0.22, -0.06);
  return centred(g);
}

function eye(): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(0.17, 8, 6);
  paint(g, 37, 0, (_x, _y, z, _k, c) => c.set(z > 0.15 ? 0x111111 : z > 0.11 ? 0x3d5a4a : z < -0.1 ? 0x8a1a1a : 0xe9e3d6));
  g.computeVertexNormals();
  return g;
}

const _turn = new THREE.Quaternion();
const _y = new THREE.Vector3(0, 1, 0);
const _z = new THREE.Vector3(0, 0, 1);

/** Builds the kit's geometries and its layout in one head. */
function buildKit(): { geometry: Map<ChunkKind, THREE.BufferGeometry>; pieces: KitPiece[] } {
  const cranium = craniumThird();
  const jaw = jawHalf();
  const brain = brainHalf();
  const pieces: KitPiece[] = [];
  const piece = (kind: ChunkKind, at: THREE.Vector3, q: THREE.Quaternion) => pieces.push({ kind, at: at.clone().applyQuaternion(q), q: q.clone() });
  for (let i = 0; i < 3; i++) piece('cranium', cranium.at, _turn.setFromAxisAngle(_y, (i * TAU) / 3));
  piece('jaw', jaw.at, _turn.identity());
  // The other half is the same ring turned over onto the other side.
  piece('jaw', jaw.at, _turn.setFromAxisAngle(_z, Math.PI));
  pieces[pieces.length - 1]!.at.y = jaw.at.y;
  piece('brain', brain.at, _turn.identity());
  piece('brain', brain.at, _turn.setFromAxisAngle(_y, Math.PI));
  for (const side of [-1, 1]) piece('eye', new THREE.Vector3(0.33 * side, 0, 0.84), _turn.identity());
  return { geometry: new Map([['cranium', cranium.g], ['jaw', jaw.g], ['brain', brain.g], ['eye', eye()]]), pieces };
}

/** A kit piece's collider half-size against its head radius (a ribcage fragment's: its body's scale). A plain lump uses 0.72 of its size. */
const KIT_BOX: Partial<Record<Exclude<ChunkKind, CutKind>, number>> = {
  cranium: 0.42, jaw: 0.3, brain: 0.3, eye: 0.17, ribsUL: 0.055, ribsLL: 0.055, ribsUR: 0.055, ribsLR: 0.055, sternum: 0.035, spine: 0.045,
};
const ORGAN_SET: ReadonlySet<ChunkKind> = new Set(ORGANS);
// Both loose lungs use the same shared mesh and material response.
const SHAPE_ID: Record<OrganKind, number> = { lung: Organ.lungL, liver: Organ.liver, heart: Organ.heart, stomach: Organ.stomach };
const SOFT_PIECES: ReadonlySet<ChunkKind> = new Set([...ORGANS, 'meat', 'viscera', 'brain', 'eye']);
const WET_CHUNK = { wet: true };
const DRY_CHUNK = { wet: false };
/** Kinds that trail a ribbon of blood as they fly (trail.ts). */
const RIBBONED: Set<ChunkKind> = new Set(ORGANS);
const LASTING: ReadonlySet<ChunkKind> = new Set([...ORGANS, ...RIB_KINDS]);
/** The long-bone shards: dry bone, which leaves no strand of blood in the air behind it. */
const BONE_SET: ReadonlySet<ChunkKind> = new Set(BONE_KINDS);

/** Curved plate: a fragment of cranium, thin with a rough broken edge. Now only scrap, for machines. */
function shard(seed: number): THREE.BufferGeometry {
  const g = lump(seed, 0, 0.5, 0xc9b49a, 0xf0e6d2);
  g.scale(1, 0.34, 0.8);
  g.computeVertexNormals();
  return g;
}

const _tint = new THREE.Color();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _hide = new THREE.Matrix4().makeScale(0, 0, 0);
const _none = new THREE.Quaternion();
const _rot = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _o = new THREE.Vector3();
const _burstPos = new THREE.Vector3();
const _quiverDir = new THREE.Vector3();
const _toward = new THREE.Vector3(), _look = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _downward = new THREE.Vector3(0, -1, 0);
const _ang = { x: 0, y: 0, z: 0 };
const _floor: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
/** Speed (m/s) above which loose chunks enable Rapier CCD to prevent tunneling through thin floors. */
const CHUNK_CCD_SPEED = 4.0;
const CHUNK_CCD_SPEED_SQ = CHUNK_CCD_SPEED * CHUNK_CCD_SPEED;

function markRange(attr: THREE.BufferAttribute, slot: number, stride: number): void {
  const start = slot * stride;
  const end = start + stride;
  const ranges = attr.updateRanges;
  if (ranges.length === 0) {
    attr.addUpdateRange(start, stride);
  } else {
    const r = ranges[0]!;
    const lo = Math.min(r.start, start);
    const hi = Math.max(r.start + r.count, end);
    r.start = lo;
    r.count = hi - lo;
  }
  attr.needsUpdate = true;
}

declare module '../core/contracts' {
  interface GoreSystem {
    chunks?: Pick<ChunkField, 'replayChunks'>;
  }
}

export class ChunkField {
  private readonly meshes = new Map<ChunkKind, THREE.InstancedMesh>();
  private readonly slots = new Map<ChunkKind, Chunk[]>();
  private readonly ring = new Map<ChunkKind, number>();
  private readonly live: Chunk[] = [];
  /** Compact list of currently alive chunks across all kinds (swap-removed on retire). */
  private readonly aliveList: Chunk[] = [];
  private supportCursor = 0;
  /** Compact list of currently alive organ chunks (swap-removed on retire). */
  private readonly aliveOrgans: Chunk[] = [];
  readonly organPieces: readonly OrganPiece[] = this.aliveOrgans;
  private organContacts?: OrganContacts;
  private readonly details: OrganDetail[] = [];
  private spare?: OrganDetail;
  private readonly chosen: Chunk[] = [];
  private readonly ranks = new Float64Array(4);
  private readonly squeeze = Gore6.squeeze ? new OrganSqueeze() : undefined;
  /** Count of currently alive pieces per kind (for toggling `mesh.visible` when empty). */
  private readonly kindAlive = new Map<ChunkKind, number>();
  /** Every slot of every kind, kept for full lookup when needed. */
  private readonly all: Chunk[] = [];
  private ready = false;
  private nextSlosh = 0;
  private kit: KitPiece[] = [];
  /** Where each ribcage fragment sits in the chest bone's frame, for a 1.85 m body. */
  private readonly ribAt = new Map<ChunkKind, THREE.Vector3>();
  /** Half size of each soft or curved piece's own shape, for a collider it lies on instead of sinking through. */
  private readonly extent = new Map<ChunkKind, THREE.Vector3>();
  /**
   * The floor under the gib being thrown, set by gore around one: nothing starts below it. A body lying down puts its
   * organs and ribs under the floor, and pieces started inside the floor are pushed out through it as often as up.
   */
  floor = -Infinity;
  /**
   * How burnt the body is that the pieces spawned next come from, 0..1 (Gore.gib sets it round a gib and clears it): each
   * is tinted toward char by that much, by its instance colour. A burnt man's pieces are dark, not fresh red.
   */
  char = 0;
  /** World time the floor was last cleared of them (`dismiss`): a piece that came to rest before it shrinks away. */
  private dismissed = -Infinity;
  /** The share the draws were last cut to (`share`). */
  private shared = -1;
  /** One past the highest slot each common kind has used since the last clear. */
  private readonly high = new Map<ChunkKind, number>();

  constructor(private readonly ctx: Ctx, private readonly blood: BloodField, private readonly impacts: ImpactEvents, private readonly trail: GibTrail | null = null) {}

  /** Builds the instanced meshes. Called at load, because doing it on the first gib stalls that frame. */
  ensure(): void {
    if (this.ready) return;
    this.ready = true;
    const { render } = this.ctx;
    const wet = (roughness: number, clearcoat: number, glow = 0, surface?: 'bowel' | 'organ' | 'fragment' | 'bone') => {
      const m = new THREE.MeshPhysicalMaterial({
        vertexColors: true, flatShading: true, roughness, metalness: 0, clearcoat, clearcoatRoughness: 0.2,
        // A breath of its own colour: in a dark, blue-lit map, dark red and bone on dark floor read as nothing.
        ...(glow ? { emissive: new THREE.Color(glow) } : {}),
      });
      // A burnt body's pieces are cooked: dry and dark, with none of that glow (cooked.ts).
      cookable(m);
      if (Gore4.viscera && surface) {
        if (surface === 'bowel') membrane(m, true, true);
        else if (surface === 'organ') membrane(m, false);
        else fragmentSurface(m, surface === 'bone');
      }
      return render.materials?.patch ? render.materials.patch(m) ?? m : m;
    };
    const make = (kind: Exclude<ChunkKind, CutKind>, geometry: THREE.BufferGeometry, material: THREE.Material) => this.make(kind, geometry, material, ChunkTuning.capacity[kind], true);
    // Soft torn flesh, smooth-shaded and wet (organs.ts): faceted lumps read as red gems.
    const flesh = buildFlesh();
    if (Gore4.viscera) tearFragment(flesh.get('meat')!);
    const meat = wet(0.24, 0.9, 0x180304, 'fragment');
    (meat as THREE.MeshPhysicalMaterial).flatShading = false;
    make('meat', flesh.get('meat')!, meat);
    const gut = wet(0.33, 0.74, 0x180304, 'bowel');
    gut.flatShading = false;
    make('viscera', flesh.get('viscera')!, gut);
    const splinter = wet(0.45, 0.3, 0, 'bone');
    (splinter as THREE.MeshPhysicalMaterial).flatShading = false;
    make('bone', flesh.get('bone')!, splinter);
    const kit = buildKit();
    this.kit = kit.pieces;
    const shell = wet(0.5, 0.2, 0, 'bone');
    shell.side = THREE.DoubleSide;
    make('cranium', kit.geometry.get('cranium')!, shell);
    make('jaw', kit.geometry.get('jaw')!, splinter);
    make('brain', kit.geometry.get('brain')!, wet(0.22, 1));
    make('eye', kit.geometry.get('eye')!, wet(0.15, 1));
    if (Gore6.contact) {
      const shell = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.34, metalness: 0.39 });
      make('scrap', laminate(), render.materials?.patch ? render.materials.patch(shell) ?? shell : shell);
    } else make('scrap', shard(41), wet(0.4, 0));
    // Organs shade smooth: swollen and wet, not faceted like torn meat.
    const organ = wet(0.1, 1, 0x3c0c0f, 'organ');
    (organ as THREE.MeshPhysicalMaterial).flatShading = false;
    for (const [kind, g] of buildOrgans()) make(kind, g, organ);
    const ribs = wet(0.42, 0.35, 0x1e1a14);
    (ribs as THREE.MeshPhysicalMaterial).flatShading = false;
    for (const [kind, g] of buildRibcage()) {
      const c = centred(g);
      this.ribAt.set(kind, c.at);
      make(kind, c.g, ribs);
    }
    // The long-bone shard kit (bonekit.ts): a limb's bones in pieces, as the kit above is a head's.
    const shards = wet(0.44, 0.3, 0x1c1812, 'bone');
    (shards as THREE.MeshPhysicalMaterial).flatShading = false;
    for (const [kind, g] of buildBoneKit()) {
      if (Gore4.viscera && (kind === 'boneShaft' || kind === 'boneSliver')) bendShard(g);
      make(kind, g, shards);
    }
    // Organs, flesh and ribs rest on boxes of their own bounds (most of them: a round thing sits a little into a box).
    for (const kind of [...ORGANS, ...RIB_KINDS, ...BONE_KINDS, 'meat', 'viscera', 'bone'] as ChunkKind[]) {
      const g = this.meshes.get(kind)?.geometry;
      if (!g) continue;
      g.computeBoundingBox();
      this.extent.set(kind, g.boundingBox!.getSize(new THREE.Vector3()).multiplyScalar(RIB_KINDS.includes(kind as RibKind) ? 0.45 : 0.4));
    }
    if (Gore4.viscera) {
      for (const kind of ORGANS) OrganInertia.bind(kind, this.meshes.get(kind)!.geometry, this.slots.get(kind)!);
    }
  }

  private make(kind: ChunkKind, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], cap: number, warmCommon = false): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    for (let i = 0; i < cap; i++) mesh.setMatrixAt(i, _hide);
    // Every kind has a colour per piece from the start, all white: one program for burnt and unburnt alike.
    mesh.setColorAt(0, burnTint(_tint, 0));
    if (warmCommon) {
      // Draw 1 degenerate instance once at load to pre-compile the shader, then hide until a piece actually spawns.
      mesh.count = 1;
      const own = new Set(Array.isArray(material) ? material : [material]);
      mesh.onAfterRender = (_renderer, _scene, _camera, _geometry, used) => {
        own.delete(used);
        if (own.size > 0) return;
        mesh.onAfterRender = () => {};
        this.settleKind(kind, mesh);
        if ((this.kindAlive.get(kind) ?? 0) === 0) {
          mesh.count = 0;
          mesh.visible = false;
        }
      };
    }
    this.ctx.render.scene.add(mesh);
    this.meshes.set(kind, mesh);
    this.ring.set(kind, 0);
    this.kindAlive.set(kind, 0);
    const slots: Chunk[] = Array.from({ length: cap }, (_, slot) => ({
      kind, slot, generation: 0, body: null, size: 0, bulk: 0, sx: 1, sy: 1, sz: 1, born: 0, bornFrame: -1, simAt: 0, still: 0, restedAt: -1, speed: 0, splats: 0, nextThud: 0, wob: 0, wobV: 0, sag: 0, kickAt: 0, floorY: 0, trailAt: 0, ribbon: null, dry: false, hx: 0, hy: 0, hz: 0, perched: false, roused: false, ccd: false, alive: false, aliveIdx: -1, organIdx: -1,
      p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(),
    }));
    this.slots.set(kind, slots);
    this.all.push(...slots);
    return mesh;
  }

  /**
   * A kind of piece cut from one archetype's own body (a slab of its trunk, slabs.ts): its geometry in metres as it sits
   * on that body, so it is thrown at size 1 and never stretched; `half` is half its bounds, for the box it rests on;
   * `cap` how many may be in the world. Its mesh is drawn once at load, out of sight, so its programs compile there and
   * not on the first gib, and after that only while one of them is in the world: thirteen archetypes of six slabs would
   * otherwise be a hundred and fifty draws of nothing every frame.
   */
  register(kind: CutKind, geometry: THREE.BufferGeometry, material: THREE.Material | THREE.Material[], half: THREE.Vector3, cap: number, origin?: THREE.Vector3): void {
    if (this.meshes.has(kind)) return;
    this.ensure();
    // A temporary damaged skin must never replace an entry in the caller's material array.
    const mesh = this.make(kind, geometry, Array.isArray(material) ? material.slice() : material, cap);
    this.extent.set(kind, half.clone().multiplyScalar(0.85));
    RIBBONED.add(kind);
    this.cut.set(kind, 0);
    if (origin && Array.isArray(material) && geometry.hasAttribute('skinWeight')) {
      this.cutSkins.set(kind, { original: material[0]!, origin });
    }
    // All humanoid archetypes share the exact same character shader program; warm only one representative mesh per unique
    // program signature so we pre-compile the shader at load without uploading 100+ MB of unused archetype 1024^2 textures.
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const progKey = mats.map(m => `${m.type}:${m.customProgramCacheKey?.() ?? ''}:${JSON.stringify((m as THREE.MeshStandardMaterial).defines ?? '')}`).join('|');
    if (this.warmedPrograms.has(progKey)) {
      this.settleKind(kind, mesh);
      mesh.visible = false;
      return;
    }
    this.warmedPrograms.add(progKey);
    // The first representative warms the rigid wound shader as well. The clean
    // instanced skin already warms on the waist piece (SliceField.warm).
    const draw = this.cutSkins.get(kind);
    if (draw && this.ctx.game?.state === 'boot') {
      draw.skin = new FragmentSkin(draw.original, draw.origin, cap);
      draw.skin.write(0);
      mats[0] = draw.skin.material;
    }
    // Drawn with each of its own materials, that is: a depth pass draws it with another, and compiles nothing of these.
    const firstSkin = mats[0]!;
    const own = new Set(mats);
    mesh.onAfterRender = (_renderer, _scene, _camera, _geometry, used) => {
      // The slot can acquire or release a damaged skin before its first draw.
      if (used === mats[0]) own.delete(firstSkin);
      else own.delete(used);
      if (own.size > 0) return;
      mesh.onAfterRender = () => {};
      this.settleKind(kind, mesh);
      if (this.cut.get(kind) === 0) mesh.visible = false;
    };
  }

  /** Pieces alive of each registered kind, and the kinds whose mesh has been drawn once. */
  private readonly cut = new Map<ChunkKind, number>();
  private readonly cutSkins = new Map<ChunkKind, { original: THREE.Material; origin: THREE.Vector3; skin?: FragmentSkin }>();

  private releaseSkin(kind: ChunkKind): void {
    const draw = this.cutSkins.get(kind);
    if (!draw?.skin) return;
    const mesh = this.meshes.get(kind)!;
    if (Array.isArray(mesh.material)) mesh.material[0] = draw.original;
    draw.skin.dispose();
    draw.skin = undefined;
  }

  /** A kind's programs are compiled: from now on it is drawn only while one of its pieces can be seen. */
  private settleKind(kind: ChunkKind, mesh: THREE.InstancedMesh): void {
    this.drawn.add(kind);
    placedPieces(mesh);
  }

  private readonly drawn = new Set<ChunkKind>();
  private readonly warmedPrograms = new Set<string>();

  /**
   * One whole ribcage bursting: each of `kinds` starts where it sits in the chest (`at`, turned `turn`, at `scale` of a 1.85 m
   * body) and flies out from the middle of it and on along `dir`. All six together read as a ribcage for a frame.
   */
  burstRibs(
    at: THREE.Vector3, turn: THREE.Quaternion, scale: number, dir: THREE.Vector3, kinds: readonly RibKind[], push: number, pop = 1,
    thrown?: (from: THREE.Vector3, out: THREE.Vector3) => unknown,
  ): void {
    this.ensure();
    for (const kind of kinds) {
      const local = this.ribAt.get(kind)!;
      const p = _p.copy(local).multiplyScalar(scale).applyQuaternion(turn);
      // Out from the cage's middle, a little above the chest bone, rotated with the torso.
      const out = _o.set(local.x, (local.y - 0.1) * 0.6, local.z).applyQuaternion(turn).normalize();
      p.add(at);
      const out2 = rand(2, 3.6) * pop;
      out.set(out.x * out2 + dir.x * push * rand(0.6, 1), out.y * out2 + dir.y * push + rand(1.5, 3.5) * pop, out.z * out2 + dir.z * push * rand(0.6, 1));
      // A gib says how its own pieces leave (`GibThrow` in index.ts).
      thrown?.(p, out);
      this.spawn(kind, p.x, p.y, p.z, out.x, out.y, out.z, scale, turn, 10 * pop);
    }
  }

  /**
   * A head coming apart: the kit's nine pieces start where they sit in the head (`turn` is the head's facing, `r` its
   * radius) and fly out from its centre together, pushed on along `dir`.
   */
  burstHead(center: THREE.Vector3, turn: THREE.Quaternion, r: number, dir: THREE.Vector3, impact?: HeadImpact, gone = 0): void {
    this.ensure();
    // Same kit and draw budget. Buckshot drives a wide cone while a fast
    // rifle round carries the far wall downrange ahead of the softer pieces.
    const spread = impact === 'buck' ? 1.75 : impact === 'rifle' ? 1.12 : 1;
    const drive = !impact ? 1 : impact === 'buck' ? 1.25 : impact === 'rifle' ? 1.85 : 2.35;
    for (const k of this.kit) {
      if (gone && (k.kind === 'brain' && gone & (1 << Organ.brain)
        || k.kind === 'jaw' && gone & (1 << FacePart.jaw)
        || k.kind === 'eye' && gone & (1 << (k.at.x > 0 ? FacePart.leftEye : FacePart.rightEye)))) continue;
      const p = _p.copy(k.at).applyQuaternion(turn);
      const out = _o.copy(p).normalize();
      p.multiplyScalar(r).add(center);
      const pop = (k.kind === 'brain' ? 2.2 : 3.4) * spread * (0.85 + Math.random() * 0.3);
      const push = (k.kind === 'brain' ? 2.5 : 3.5) * drive;
      _rot.copy(turn).multiply(k.q);
      this.spawn(
        k.kind, p.x, p.y, p.z,
        out.x * pop + dir.x * push, out.y * pop + dir.y * push + 2, out.z * pop + dir.z * push,
        r, _rot, 9,
      );
    }
  }

  /** Throws one piece. Oldest in its kind is reclaimed when the slots are full. */
  spawn(
    kind: ChunkKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number,
    rotation?: THREE.Quaternion, spin = 30, instanceData = 0, surface?: FragmentSurface,
  ): (FlyingPiece & { readonly inertia?: OrganInertia }) | void {
    if (!Number.isFinite(x + y + z + vx + vy + vz + size + spin + (rotation?.lengthSq() ?? 0))) return;
    this.ensure();
    const ring = this.ring.get(kind)!;
    const slots = this.slots.get(kind)!;
    if (this.shared !== ChunkTuning.share) this.share();
    // A kind cut from one archetype's own body keeps all of its own small room: the share is for the common kinds.
    const limit = kind in ChunkTuning.capacity ? Math.max(1, Math.round(slots.length * ChunkTuning.share)) : slots.length;
    const c = slots[ring < limit ? ring : 0]!;
    this.ring.set(kind, (c.slot + 1) % limit);
    const tinted = this.meshes.get(kind)!;
    if (kind in ChunkTuning.capacity) {
      const nextHigh = Math.max(this.high.get(kind) ?? 0, c.slot + 1);
      this.high.set(kind, nextHigh);
      tinted.count = Math.min(limit, nextHigh);
      tinted.visible = true;
    }
    // An organ whose slot is wanted does not just go: it bursts where it lies.
    if (c.alive && ORGAN_SET.has(kind) && c.restedAt >= 0) this.burst(c, _up);
    else if (c.alive) this.retire(c);
    // Burnt (`char`): toward black, unevenly, so a heap of them is not one flat colour.
    burnTint(_tint, this.char, 0.18, this.ctx.time.elapsed, instanceData);
    // Plain scrap uses a real RGB instance colour. The other kinds retain
    // the birth time and blood layer consumed by their material patches.
    if (Gore6.contact && kind === 'scrap') coating(_tint, instanceData);
    tinted.setColorAt(c.slot, _tint);
    markRange(tinted.instanceColor!, c.slot, 3);
    c.dry = this.char >= FireTuning.sootFrom;

    if (this.live.length >= ChunkTuning.maxBodies) this.ghost(this.live[0]!);

    const extent = this.extent.get(kind);
    const own = this.cut.get(kind);
    const box = own !== undefined ? 1 : KIT_BOX[kind as Exclude<ChunkKind, CutKind>];
    const hx = size * (box ?? 0.72);
    // The kit's pieces fit together into a head or a ribcage, and a slab is a piece of one man: they keep their shape.
    c.sx = box === undefined ? 0.75 + Math.random() * 0.5 : 1;
    c.sy = box === undefined ? 0.75 + Math.random() * 0.5 : 1;
    c.sz = box === undefined ? 0.75 + Math.random() * 0.5 : 1;
    if (own !== undefined) {
      // A slot in the shared mesh owns its surface until it retires. A clean
      // replacement must erase the previous occupant even if its siblings are wounded.
      const draw = this.cutSkins.get(kind);
      if (draw && surface && !draw.skin && Array.isArray(tinted.material)) {
        draw.skin = new FragmentSkin(draw.original, draw.origin, slots.length);
        tinted.material[0] = draw.skin.material;
      }
      draw?.skin?.write(c.slot, surface);
      this.cut.set(kind, own + 1);
      tinted.visible = true;
    }
    // Never started under the floor of the gib it came out of, however it is turned: a body lying down turns its
    // ribcage on its side, and a piece started half in a thin floor is pushed out of either face of it.
    const reach = extent ? Math.max(extent.x * c.sx, extent.y * c.sy, extent.z * c.sz) * size : hx;
    y = Math.max(y, this.floor + reach + 0.01);
    // Thin plates and long bones need a box. A sphere would roll forever.
    if (extent) {
      c.hx = extent.x * size * c.sx;
      c.hy = extent.y * size * c.sy;
      c.hz = extent.z * size * c.sz;
    } else {
      c.hx = c.hz = hx;
      c.hy = kind === 'cranium' ? hx * 0.5 : hx;
    }
    c.p.set(x, y, z);
    c.q.copy(rotation ?? _none);
    c.perched = false;
    c.roused = false;
    this.embody(c, vx, vy, vz, spin);
    c.size = size;
    c.bulk = own !== undefined && extent ? Math.max(extent.x, extent.y, extent.z) * 0.6 : box === undefined ? size : hx;
    c.born = this.ctx.time.elapsed;
    c.bornFrame = this.ctx.time.frame;
    c.simAt = c.born;
    c.still = 0;
    c.restedAt = -1;
    c.speed = Math.hypot(vx, vy, vz);
    c.splats = 0;
    c.nextThud = 0;
    c.inertia?.reset(c.q);
    if (c.inertia?.pressure) c.inertia.pressure.ink = !c.dry && this.squeeze ? Math.min(0.84, 38 * size * size) : 0;
    c.wob = 0;
    c.wobV = 0;
    c.sag = 0;
    c.kickAt = 0;
    c.trailAt = 0;
    // An organ or a slab draws a ribbon behind it; a lump of meat or a rib fragment leaves strands.
    c.ribbon = this.trail && RIBBONED.has(kind) && !c.dry ? this.trail.open(c) : null;
    c.alive = true;
    c.aliveIdx = this.aliveList.length;
    this.aliveList.push(c);
    const active = this.kindAlive.get(kind) ?? 0;
    if (!active) tinted.userData.detachedFrame = c.bornFrame;
    this.kindAlive.set(kind, active + 1);
    if (ORGAN_SET.has(kind)) {
      c.organIdx = this.aliveOrgans.length;
      this.aliveOrgans.push(c);
    }
    if (c.organIdx >= 0 || kind === 'viscera') this.slosh(c, 1);
    c.generation++;
    this.live.push(c);
    return c;
  }

  /** One slosh for a spill spread over several frames. Distant spills must not silence a nearby one. */
  private slosh(c: Chunk, strength: number): void {
    if (c.dry || this.ctx.time.elapsed < this.nextSlosh) return;
    const listener = this.ctx.player?.position;
    if (listener?.isVector3 && c.p.distanceToSquared(listener) > 18 * 18) return;
    this.nextSlosh = this.impacts.rustle('slosh', strength, c.p, 'flesh', this.nextSlosh, 0.25);
  }

  /** Gives `c` a body where it is (`p`, `q`), at this speed and spin. */
  private embody(c: Chunk, vx: number, vy: number, vz: number, spin: number): void {
    const { R, world } = this.ctx.physics;
    const fast = vx * vx + vy * vy + vz * vz >= CHUNK_CCD_SPEED_SQ;
    _ang.x = (Math.random() - 0.5) * spin;
    _ang.y = (Math.random() - 0.5) * spin;
    _ang.z = (Math.random() - 0.5) * spin;
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(c.p.x, c.p.y, c.p.z)
        .setRotation(c.q)
        .setLinvel(vx, vy, vz)
        .setAngvel(_ang)
        .setLinearDamping(0.1)
        .setAngularDamping(0.9)
        // Small and thrown at up to 15 m/s: without CCD fast pieces cross a thin floor; disable once slowed below 4 m/s.
        .setCcdEnabled(fast),
    );
    world.createCollider(
      R.ColliderDesc.cuboid(c.hx, c.hy, c.hz)
        .setDensity(1100)
        .setFriction(ChunkTuning.friction)
        .setRestitution(ChunkTuning.restitution)
        // The world, and bodies at rest (rag.ts REST_GROUPS, the only `Ragdoll` shapes that will meet `Debris`): a piece
        // lies on a heap, where it used to fall through every body on the floor.
        .setCollisionGroups(groups(CG.Debris, CG.World | CG.Ragdoll)),
      body,
    );
    c.body = body;
    c.ccd = fast;
  }

  /**
   * A body at rest whose capsules filled the box `lo`..`hi` has gone from under whatever lay on it (it woke, sank or
   * burst): each piece at rest on it is put back on physics where it lies, and falls. A few a call; with no room for
   * another body a piece flies down to the floor by itself (`ghost`). Returns how many.
   */
  unsettle(lo: THREE.Vector3, hi: THREE.Vector3): number {
    let n = 0;
    const alive = this.aliveList;
    for (let i = 0; i < alive.length && n < 12; i++) {
      const c = alive[i]!;
      if (c.restedAt < 0 || !c.perched || c.body) continue;
      const p = c.p;
      if (p.x < lo.x - 0.15 || p.x > hi.x + 0.15 || p.z < lo.z - 0.15 || p.z > hi.z + 0.15 || p.y < lo.y - 0.1 || p.y > hi.y + 0.6) continue;
      n++;
      c.restedAt = -1;
      c.perched = false;
      c.roused = true;
      c.simAt = this.ctx.time.elapsed;
      c.still = 0;
      c.speed = 0;
      c.v.set(0, 0, 0);
      if (this.live.length >= ChunkTuning.maxBodies) {
        // Drop to the next floor without a body. Removing a piece swaps another into this slot.
        _o.set(p.x, p.y + 0.1, p.z);
        if (!this.ctx.physics.raycastInto(_o, _downward, 40, CG.World, _floor)) {
          this.retire(c);
          i--;
        } else if (p.y > _floor.point.y + 0.1) {
          c.floorY = _floor.point.y + Math.min(0.08, c.bulk * 0.6);
          this.ghosts.push(c);
        } else c.restedAt = c.simAt;
        continue;
      }
      this.embody(c, 0, 0, 0, 0);
      this.live.push(c);
    }
    return n;
  }

  private dropBody(c: Chunk, retiring = false): void {
    if (c.body) {
      c.body.translation(c.p);
      c.body.rotation(c.q);
      this.ctx.physics.world.removeRigidBody(c.body);
      c.body = null;
      // On the world's own floor, or on something else: a ray from its middle as long as the piece could reach lying any
      // way up, and a few centimetres more.
      c.perched = !retiring && !this.ctx.physics.raycastInto(c.p, _downward, Math.max(c.hx, c.hy, c.hz) + 0.06, CG.World, _floor);
    }
    c.restedAt = this.ctx.time.elapsed;
    const at = this.live.indexOf(c);
    if (at >= 0) {
      this.live[at] = this.live[this.live.length - 1]!;
      this.live.pop();
    }
    if (!retiring) this.write(c, 1);
  }

  /**
   * Over the cap on bodies, the oldest piece in flight gives its body up. It used to stop where it was, which with pieces
   * thrown high for a second (the gore update) was in mid-air, for good. Now it flies on without one: along its own arc
   * under the world's gravity to the floor under it, where it rests. It bounces off nothing on the way.
   */
  private ghost(c: Chunk): void {
    const body = c.body;
    if (!body) return;
    body.linvel(c.v);
    this.dropBody(c);
    _o.copy(c.p);
    _o.y += 0.1;
    if (!this.ctx.physics.raycastInto(_o, _downward, 40, CG.World, _floor)) {
      this.retire(c);
      return;
    }
    c.floorY = _floor.point.y + Math.min(0.08, c.bulk * 0.6);
    if (c.p.y <= c.floorY + 0.08 && c.v.lengthSq() < 1.5) return;
    if (c.p.y <= c.floorY + 0.02) return;
    c.restedAt = -1;
    this.ghosts.push(c);
  }

  /** Pieces flying on with no body (`ghost`). */
  private readonly ghosts: Chunk[] = [];

  private retire(c: Chunk): void {
    if (c.body) this.dropBody(c, true);
    const flying = this.ghosts.indexOf(c);
    if (flying >= 0) this.ghosts.splice(flying, 1);
    if (c.alive) {
      c.alive = false;
      if (c.aliveIdx >= 0) {
        const last = this.aliveList.pop()!;
        if (c.aliveIdx < this.aliveList.length) {
          this.aliveList[c.aliveIdx] = last;
          last.aliveIdx = c.aliveIdx;
        }
        c.aliveIdx = -1;
      }
      if (c.organIdx >= 0) {
        const last = this.aliveOrgans.pop()!;
        if (c.organIdx < this.aliveOrgans.length) {
          this.aliveOrgans[c.organIdx] = last;
          last.organIdx = c.organIdx;
        }
        c.organIdx = -1;
        c.detail?.clear();
        c.detail = undefined;
        if (c.inertia) c.inertia.section = undefined;
      }
      const nextAlive = Math.max(0, (this.kindAlive.get(c.kind) ?? 1) - 1);
      this.kindAlive.set(c.kind, nextAlive);
      const mesh = this.meshes.get(c.kind)!;
      mesh.setMatrixAt(c.slot, _hide);
      markRange(mesh.instanceMatrix, c.slot, 16);
      const own = this.cut.get(c.kind);
      if (own !== undefined) {
        this.cut.set(c.kind, own - 1);
        if (own <= 1) {
          this.releaseSkin(c.kind);
          if (this.drawn.has(c.kind)) mesh.visible = false;
        }
      } else if (nextAlive === 0 && this.drawn.has(c.kind)) {
        mesh.visible = false;
      }
    }
  }

  private readonly heldChunks: { chunk: Chunk; generation: number; matrix: THREE.Matrix4 }[] = [];

  /** During bullet flight the world is frozen. The director hides whole new meshes, leaving only mixed batches here. */
  replayChunks(frame?: number): void {
    for (const { chunk, generation, matrix } of this.heldChunks) {
      if (!chunk.alive || chunk.generation !== generation || chunk.detail) continue;
      const mesh = this.meshes.get(chunk.kind)!;
      mesh.setMatrixAt(chunk.slot, matrix);
      markRange(mesh.instanceMatrix, chunk.slot, 16);
    }
    this.heldChunks.length = 0;
    if (frame === undefined) return;
    for (const chunk of this.aliveList) {
      if (chunk.bornFrame !== frame || chunk.detail) continue;
      const mesh = this.meshes.get(chunk.kind)!;
      if (mesh.userData.detachedFrame === frame) continue;
      const matrix = new THREE.Matrix4();
      mesh.getMatrixAt(chunk.slot, matrix);
      this.heldChunks.push({ chunk, generation: chunk.generation, matrix });
      mesh.setMatrixAt(chunk.slot, _hide);
      markRange(mesh.instanceMatrix, chunk.slot, 16);
    }
  }

  private write(c: Chunk, scale: number): void {
    const s = c.size * scale;
    _m.compose(c.p, c.q, _s.set(s * c.sx, s * c.sy, s * c.sz));
    // A soft organ is squashed along the world's up, whichever way it lies, and spreads as much as it loses in height.
    const w = c.wob + c.sag * OrganTuning.sag;
    if (w !== 0) {
      const flat = 1 - w;
      const wide = 1 / Math.sqrt(Math.max(0.3, flat));
      const e = _m.elements;
      // Rows of the turn-and-size part: x and z spread, y flattens, about the piece's own middle less its sink to the floor.
      e[0] = e[0]! * wide; e[4] = e[4]! * wide; e[8] = e[8]! * wide;
      e[1] = e[1]! * flat; e[5] = e[5]! * flat; e[9] = e[9]! * flat;
      e[2] = e[2]! * wide; e[6] = e[6]! * wide; e[10] = e[10]! * wide;
      e[13] = e[13]! - Math.max(0, w) * c.bulk * 0.5;
    }
    if (c.detail) {
      c.detail.pose(_m);
      return;
    }
    const mesh = this.meshes.get(c.kind)!;
    mesh.setMatrixAt(c.slot, _m);
    markRange(mesh.instanceMatrix, c.slot, 16);
  }

  /** World time each kind last had a piece in the air: only those cast shadows (`ChunkTuning.shadowFor`). */
  private readonly flewAt = new Map<ChunkKind, number>();
  /** Compact list of kinds currently casting shadows, avoiding iterating all 150+ meshes every frame. */
  private readonly shadowKinds: ChunkKind[] = [];
  private readonly shadowSet = new Set<ChunkKind>();

  private markShadow(kind: ChunkKind, now: number): void {
    this.flewAt.set(kind, now);
    if (!this.shadowSet.has(kind)) {
      this.shadowSet.add(kind);
      this.shadowKinds.push(kind);
      const mesh = this.meshes.get(kind);
      if (mesh) mesh.castShadow = true;
    }
  }

  update(dt: number): void {
    if (!this.ready) return;
    this.hitGeneration = -1;
    if (this.aliveList.length === 0 && this.shadowKinds.length === 0) {
      if (this.ctx.render.wetFocus?.w) this.focus(dt);
      return;
    }
    const now = this.ctx.time.elapsed;
    const t = ChunkTuning;
    for (let i = 0; i < this.live.length; i++) this.markShadow(this.live[i]!.kind, now);
    for (let i = 0; i < this.ghosts.length; i++) this.markShadow(this.ghosts[i]!.kind, now);
    for (let i = this.shadowKinds.length - 1; i >= 0; i--) {
      const kind = this.shadowKinds[i]!;
      if (now - (this.flewAt.get(kind) ?? -Infinity) >= t.shadowFor) {
        const mesh = this.meshes.get(kind);
        if (mesh) mesh.castShadow = false;
        this.shadowSet.delete(kind);
        this.shadowKinds[i] = this.shadowKinds[this.shadowKinds.length - 1]!;
        this.shadowKinds.pop();
      }
    }
    for (let i = this.live.length - 1; i >= 0; i--) {
      const c = this.live[i]!;
      const body = c.body!;
      const pvx = c.v.x, pvy = c.v.y, pvz = c.v.z;
      body.translation(c.p);
      body.rotation(c.q);
      body.linvel(c.v);
      const speed = c.v.length();
      if (!Number.isFinite(c.p.lengthSq() + c.q.lengthSq() + speed) || speed > 120 || c.p.y < -100) {
        this.retire(c);
        continue;
      }
      if (c.ccd && speed < CHUNK_CCD_SPEED) {
        body.enableCcd(false);
        c.ccd = false;
      }
      const lost = c.speed - speed;
      // A sharp loss of speed is a bounce. Stain where it hit, a few times at most per piece.
      const organ = ORGAN_SET.has(c.kind);
      // What it loses in speed on landing goes into its squash, and it springs back.
      if (organ && lost > 0.8) c.wobV += lost * OrganTuning.perSpeed * 60;
      if (organ) this.spring(c, dt);
      if (c.inertia?.pressure?.ink && dt > 0) this.squeeze?.sample(this.ctx, c, c.inertia.pressure, body, pvx, pvy, pvz);
      if (lost > t.impactSpeed && c.splats < 3 && c.kind !== 'scrap') {
        c.splats++;
        if (!c.dry) {
          const splatSize = 0.15 + c.bulk * 2.4;
          const pLen = Math.hypot(pvx, pvy, pvz);
          if (pLen > 2.5) {
            _o.set(pvx / pLen, pvy / pLen, pvz / pLen);
            this.blood.splatRay(c.p, _o, 0.85, splatSize, 'blood');
          }
          this.blood.stainBelow(c.p, 0.14 + c.bulk * 2.2, 'blood', 0.8);
        }
        // And what lies near shakes with it.
        this.quiver(c.p, Math.min(1, lost / 8), c);
      }
      // Meat drips as it flies and for a moment after, inside the blood budget's drops a frame.
      if (c.kind !== 'scrap' && c.kind !== 'bone' && !c.dry && !c.roused && now - c.born < GIB_DRIP_FOR && Math.random() < dt * GIB_DRIPS) {
        this.blood.drip(c.p, _o.copy(c.v).multiplyScalar(0.3), 0.8 + c.bulk * 8);
      }
      // The bigger pieces draw their arc in blood (trail.ts): what the eye follows out of a fireball.
      if (this.trail && !c.roused && speed > TrailTuning.minSpeed && now - c.born < TrailTuning.seconds) {
        if (c.ribbon) this.trail.feed(c.ribbon, c, c.p, c.v);
        else if (c.bulk >= TRAIL_BULK && c.kind !== 'scrap' && c.kind !== 'bone' && !BONE_SET.has(c.kind) && !c.dry && now >= c.trailAt && this.trail.leave(c.p, c.v, clamp(c.bulk * 9, 0.4, 1))) {
          c.trailAt = now + TrailTuning.strandEvery;
        }
      }
      if (lost >= ImpactTuning.organ.soft) this.land(c, lost, c.speed);
      c.speed = speed;
      this.write(c, 1);
      if (speed < 0.25) c.still += dt;
      else c.still = 0;
      if (c.still > t.settle || now - c.simAt > 7) {
        this.dropBody(c);
        if (c.perched && !this.hasSupport(c)) this.retire(c);
      }
    }
    if (this.ghosts.length > 0) {
      const p = this.ctx.physics as { gravityY?: number; world: { gravity: { y: number } } };
      const g = p.gravityY ?? p.world.gravity.y;
      for (let i = this.ghosts.length - 1; i >= 0; i--) {
        const c = this.ghosts[i]!;
        c.v.y += g * dt;
        c.p.addScaledVector(c.v, dt);
        if (!Number.isFinite(c.p.lengthSq()) || now - c.simAt > 10) {
          this.retire(c);
          continue;
        }
        if (c.p.y <= c.floorY) {
          // It may have flown off the platform it started above.
          _o.set(c.p.x, c.floorY + 0.1, c.p.z);
          if (!this.ctx.physics.raycastInto(_o, _downward, 40, CG.World, _floor)) {
            this.retire(c);
            continue;
          }
          c.floorY = _floor.point.y + Math.min(0.08, c.bulk * 0.6);
          if (c.p.y > c.floorY) {
            this.write(c, 1);
            continue;
          }
          c.p.y = c.floorY;
          this.land(c, -c.v.y, c.v.length());
          c.restedAt = now;
          this.ghosts.splice(i, 1);
          if (c.kind !== 'scrap' && !c.dry) this.blood.stainBelow(c.p, 0.14 + c.bulk * 2.2, 'blood', 0.8);
        }
        this.write(c, 1);
      }
    }
    // Props can disappear long after a piece gave up its physics body. Bound the checks even
    // on Everything, where thousands of instances may live until their slot is reused.
    const checks = Math.min(5, this.aliveList.length);
    for (let i = 0; i < checks && this.aliveList.length; i++) {
      if (this.supportCursor >= this.aliveList.length) this.supportCursor = 0;
      const c = this.aliveList[this.supportCursor++]!;
      if (c.restedAt >= 0 && now - c.restedAt > 0.5 && !this.hasSupport(c)) this.retire(c);
    }
    this.updateOrgans(dt, now);
    if (this.aliveOrgans.length || this.ctx.render.wetFocus?.w) this.focus(dt);
    if (this.aliveOrgans.length && (Gore11.shape || this.details.length)) this.updateSections(dt);
    if (Number.isFinite(t.linger) || this.dismissed > -Infinity) {
      const alive = this.aliveList;
      for (let i = alive.length - 1; i >= 0; i--) {
        const c = alive[i]!;
        if (c.restedAt < 0) continue;
        // The organs and the ribcage are what a gib is read by: they lie twice as long as torn meat.
        const age = c.restedAt <= this.dismissed ? now - this.dismissed : now - c.restedAt - t.linger * (LASTING.has(c.kind) ? 2 : 1);
        if (age <= 0) continue;
        if (age >= t.shrink) this.retire(c);
        else this.write(c, 1 - age / t.shrink);
      }
    }
  }

  /** Keep a single soft footprint around a wet piece near the centre of
   * the view. Use its projected offset without a raycast or depth readback. */
  private focus(dt: number): void {
    const { wetFocus: f, camera, qualityLevel } = this.ctx.render;
    if (!f) return;
    if (!Gore12.readable || !DevFlags.compression || !camera || qualityLevel === 0) {
      f.w = 0;
      return;
    }
    _look.set(0, 0, -1).applyQuaternion(camera.quaternion);
    let weight = 0;
    for (const c of this.aliveOrgans) {
      if (c.dry || c.slot >= this.meshes.get(c.kind)!.count) continue;
      _toward.subVectors(c.p, camera.position);
      const d = _toward.lengthSq();
      if (d > 12.25) continue;
      const along = _look.dot(_toward);
      if (along < 0.12) continue;
      const offset = d - along * along;
      if (offset > 0.16) continue;
      const fade = (1 - THREE.MathUtils.smoothstep(d, 5.76, 12.25)) *
        (1 - THREE.MathUtils.smoothstep(offset, 0.0144, 0.16));
      if (fade <= weight) continue;
      weight = fade;
      f.x = c.p.x; f.y = c.p.y; f.z = c.p.z;
    }
    f.w = Math.max(weight, f.w - dt * 8);
  }

  /** Run one contact behind the loading screen. Keep the reusable draw
   * buffers off-scene until their first real use. The provisional cut,
   * constraints and motion are dropped before the game can see them. */
  warmSection(): void {
    if (!this.ready || this.spare || this.details.length || this.aliveList.length ||
        !Gore12.warm || !Gore12.fresh || !Gore11.reopen || !Gore4.viscera ||
        !DevFlags.warmContacts || !this.sectionLimit()) return;
    const common = this.meshes.get('lung')!;
    const section = prepareLoose(common, SHAPE_ID.lung);
    if (!section) return;
    const spare = new OrganDetail(common.material);
    spare.bind(section, common, 0);
    spare.step(1 / 120, this.slots.get('lung')![0]!, false);
    spare.clear();
    this.spare = spare;
  }

  private sectionLimit(): number {
    const r = this.ctx.render, q = r.qualityLevel ?? 0;
    return !Gore11.shape || r.dynamicResolution?.starved || q < 2 ? 0 : q === 3 ? 4 : 2;
  }

  /** Give an uncut loose piece its first material field only when we
   * can afford to show the result. A directional injury without a mesh
   * must never be mistaken for a pristine surface. */
  private freshMesh(c: Chunk): THREE.InstancedMesh | undefined {
    if (!Gore12.fresh || !Gore11.reopen || !c.inertia || c.inertia.section || c.dry ||
        this.ctx.viewmodel?.execHands?.execActive) return;
    let free = this.sectionLimit();
    if (!free || this.ctx.render.camera.position.distanceToSquared(c.p) > 36) return;
    for (const d of this.details) if (d.section && --free === 0) return;
    const mesh = this.meshes.get(c.kind)!;
    if (mesh.visible && c.slot < mesh.count && mesh.geometry.attributes.aOrganDamage?.getW(c.slot) === 0) return mesh;
  }

  /** Keep the closest fitted surfaces. Hysteresis prevents two nearly
   * equal distances exchanging a mesh every frame. Loss of detail never
   * changes the owning body, pose, pressure, age or retained shape. */
  private updateSections(dt: number): void {
    const { render } = this.ctx, { chosen, ranks } = this;
    const q = render.qualityLevel ?? 0;
    const limit = this.sectionLimit();
    chosen.length = 0;
    if (limit) for (const c of this.aliveOrgans) {
      if (!c.inertia?.section || c.slot >= this.meshes.get(c.kind)!.count) continue;
      const d = render.camera.position.distanceToSquared(c.p) * (c.detail ? 0.82 : 1);
      if (d > (q === 3 ? 100 : 36)) continue;
      let j = chosen.length;
      while (j > 0 && ranks[j - 1]! > d) {
        if (j < limit) {
          chosen[j] = chosen[j - 1]!;
          ranks[j] = ranks[j - 1]!;
        }
        --j;
      }
      if (j < limit) {
        ranks[j] = d;
        chosen[j] = c;
      }
    }
    if (this.details.length) for (const c of this.aliveOrgans) {
      if (!c.detail || chosen.includes(c) && c.detail.section === c.inertia?.section) continue;
      const common = this.meshes.get(c.kind)!;
      c.detail.mesh.getMatrixAt(0, _m);
      common.setMatrixAt(c.slot, _m);
      markRange(common.instanceMatrix, c.slot, 16);
      c.detail.clear();
      c.detail = undefined;
    }
    // Nearest first. Pay full solver cost for at least the first moving
    // wall. Sleeping pieces, frozen time and uncut chunks cost no cells.
    let budget = Gore12.budget ? 2600 : Infinity;
    for (const c of chosen) {
      const common = this.meshes.get(c.kind)!;
      if (!c.detail) {
        let d = this.details.find(s => !s.section);
        if (!d) {
          d = this.spare ?? new OrganDetail(common.material);
          this.spare = undefined;
          this.details.push(d);
          render.scene.add(d.mesh);
        }
        d.mesh.userData.detachedFrame = c.bornFrame;
        d.bind(c.inertia!.section!, common, c.slot);
        c.detail = d;
        common.setMatrixAt(c.slot, _hide);
        markRange(common.instanceMatrix, c.slot, 16);
      }
      c.detail.sync(common, c.slot);
      const cells = c.detail.flex?.volume.length ?? 0;
      if (c.detail.step(dt, c, c.dry, cells > budget)) budget -= cells;
    }
    chosen.length = 0;
  }

  private hasSupport(c: Chunk): boolean {
    return supported(this.ctx.physics, c.p, Math.hypot(c.hx, c.hy, c.hz) + 0.09);
  }

  /** Physics bodies and pieces past the body cap both land where the player sees them. */
  private land(c: Chunk, lost: number, speed: number): void {
    if (c.kind === 'scrap') return;
    const wet = !c.dry && (SOFT_PIECES.has(c.kind) || this.cut.has(c.kind));
    if (!wet && lost < ImpactTuning.organ.min) return;
    const scale = clamp(c.bulk / ImpactTuning.organFullSize, ImpactTuning.organFloor, 1);
    c.nextThud = this.impacts.land('organ', lost, speed, c.p, c.nextThud, scale, wet ? WET_CHUNK : DRY_CHUNK);
  }

  /** One step of an organ's squash: a damped spring about rest. */
  private spring(c: Chunk, dt: number): void {
    const o = OrganTuning;
    const h = Math.min(dt, 1 / 30);
    c.wobV += (-o.stiff * c.wob - o.damp * c.wobV) * h;
    c.wob = clamp(c.wob + c.wobV * h, -o.most * 0.6, o.most);
  }

  /**
   * Organs lying still: they sag, go on wobbling until their spring is spent, are kicked along by a player who walks into
   * them, and burst under one who steps on them. A few dozen distance checks a frame.
   */
  private updateOrgans(dt: number, now: number): void {
    const organs = this.aliveOrgans;
    if (organs.length === 0) return;
    const o = OrganTuning;
    const player = this.ctx.player;
    const feet = player?.position?.isVector3 === true ? player.position : null;
    const v = feet && player.velocity?.isVector3 === true ? player.velocity : null;
    const speed = v ? Math.hypot(v.x, v.z) : 0;
    for (let i = organs.length - 1; i >= 0; i--) {
      const c = organs[i]!;
      const resting = c.restedAt >= 0;
      c.inertia?.advance(dt, c.q, c.v, resting);
      if (resting) {
        const moving = Math.abs(c.wob) > 0.002 || Math.abs(c.wobV) > 0.02 || c.sag < 1;
        if (moving) {
          c.sag = Math.min(1, c.sag + dt / o.sagSeconds);
          this.spring(c, dt);
          this.write(c, 1);
        }
      }
      if (!feet) continue;
      const dx = c.p.x - feet.x;
      const dz = c.p.z - feet.z;
      const reach = o.kickReach + c.bulk;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach || Math.abs(c.p.y - feet.y) > 0.45) continue;
      const d = Math.hypot(dx, dz);
      if (d < o.stepReach + c.bulk * 0.5 && speed > 0.5 && (resting || c.v.lengthSq() < 4)) {
        // Underfoot.
        this.burst(c, _up);
        continue;
      }
      if (d < reach && speed > 0.8 && now >= c.kickAt && v) {
        // Walked into: it rolls off ahead and to the side, and bursts if the walker catches it up.
        c.kickAt = now + o.kickEvery;
        this.kick(c, v.x * o.kick + (dx / (d || 1)) * 1.2, 0.9 + speed * 0.12, v.z * o.kick + (dz / (d || 1)) * 1.2);
      }
    }
    if (dt > 0 && softDetail(this.ctx)) (this.organContacts ??= new OrganContacts(this.ctx)).update(organs, o.sag);
  }

  /** Sets a piece moving again from where it lies, with a body of its own. */
  private kick(c: Chunk, vx: number, vy: number, vz: number): void {
    if (SOFT_PIECES.has(c.kind)) this.slosh(c, 0.55);
    if (c.body) {
      _ang.x = vx;
      _ang.y = vy;
      _ang.z = vz;
      if (!c.ccd && vx * vx + vy * vy + vz * vz >= CHUNK_CCD_SPEED_SQ) {
        c.body.enableCcd(true);
        c.ccd = true;
      }
      c.body.setLinvel(_ang, true);
      return;
    }
    const flying = this.ghosts.indexOf(c);
    if (flying >= 0) this.ghosts.splice(flying, 1);
    if (this.live.length >= ChunkTuning.maxBodies) this.ghost(this.live[0]!);
    c.p.y += 0.03;
    c.restedAt = -1;
    c.still = 0;
    c.perched = false;
    c.roused = true;
    c.simAt = this.ctx.time.elapsed;
    c.speed = Math.hypot(vx, vy, vz);
    c.sag = 0;
    c.wobV = 6;
    c.ribbon = null;
    this.embody(c, vx, vy, vz, 14);
    this.live.push(c);
  }

  /** Shakes every organ within reach of `at`, by `strength` 0..1: something landed there. */
  quiver(at: THREE.Vector3, strength: number, but: Chunk | null = null): void {
    const organs = this.aliveOrgans;
    if (organs.length === 0) return;
    const o = OrganTuning;
    const reach2 = o.quiverReach * o.quiverReach;
    for (let i = 0; i < organs.length; i++) {
      const c = organs[i]!;
      if (c === but) continue;
      const d2 = c.p.distanceToSquared(at);
      if (d2 > reach2) continue;
      const falloff = 1 - Math.sqrt(d2) / o.quiverReach;
      c.wobV += o.quiver * strength * falloff * (Math.random() < 0.5 ? 1 : -1);
      c.inertia?.quiver(c.p, at, strength * falloff);
      c.detail?.flex?.disturb(_quiverDir.subVectors(c.p, at).normalize(), strength * falloff * 2.8);
      if (c.restedAt >= 0) c.sag = Math.min(c.sag, 0.999);
    }
  }

  /**
   * An organ bursts: stepped on, shot, or its slot wanted. A splat where it lay, a puff, a few scraps, and it is gone.
   * `dir` is the way whatever burst it was going.
   */
  private burst(c: Chunk, dir: THREE.Vector3): void {
    const { fx, audio } = this.ctx;
    const size = c.bulk;
    _burstPos.copy(c.p);
    this.bursts++;
    this.retire(c);
    // A cooked one crumbles: scraps as dark as it was, a little ash, and nothing wet.
    const was = this.char;
    if (c.dry) {
      this.char = 1;
      fx.embers(_burstPos, 3, 0.25);
    } else {
      fx.bloodMist(_burstPos, 0.5 + size * 4);
      fx.bloodHit(_burstPos, _up, 1 + size * 6);
      this.blood.stainBelow(_burstPos, 0.45 + size * 4.5, 'blood', 1.3);
    }
    audio.play('gib_squelch', { position: _burstPos, volume: 0.45, pitch: 1.25, pitchJitter: 0.15 });
    if (!c.dry) {
      audio.play('blood_squish', { position: _burstPos, volume: 0.9, pitch: 1.05, pitchJitter: 0.12 });
      audio.play('blood_splash', { position: _burstPos, volume: 0.65, pitchJitter: 0.12, delay: 0.03 });
    }
    for (let i = 0; i < 4; i++) {
      this.spawn(
        i === 0 ? 'viscera' : 'meat', _burstPos.x, _burstPos.y + 0.04, _burstPos.z,
        dir.x * 1.5 + (Math.random() - 0.5) * 4, 1.5 + Math.random() * 2.5, dir.z * 1.5 + (Math.random() - 0.5) * 4, 0.018 + Math.random() * 0.016,
      );
    }
    this.char = was;
    this.quiver(_burstPos, 0.6);
  }

  /** Organs burst since the start, for checks. */
  bursts = 0;

  /**
   * The nearest organ a ray meets within `maxDist`, or -1. Test a loose
   * bound before looking up a view or evaluating any posed vertices.
   */
  raycastOrgan(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, ignoreBornAt?: number): number {
    let best = maxDist;
    this.hit = null;
    this.hitGeneration = -1;
    const organs = this.aliveOrgans;
    for (let i = 0; i < organs.length; i++) {
      const c = organs[i]!;
      // Simultaneous pellets must not be intercepted by a piece ejected by this blast.
      if (c.born === ignoreBornAt) continue;
      const detail = Gore11.reopen && c.detail?.section?.material && c.detail.mesh.visible ? c.detail : undefined;
      const proxy = c.bulk * 1.1;
      const r = detail || Gore12.fresh && Gore11.reopen ? Math.max(proxy, 2.25 * Math.max(c.hx, c.hy, c.hz) + 0.025) : proxy;
      const mx = c.p.x - origin.x, my = c.p.y - origin.y, mz = c.p.z - origin.z;
      const along = mx * dir.x + my * dir.y + mz * dir.z;
      if (along < -r || along - r > best) continue;
      const off2 = mx * mx + my * my + mz * mz - along * along;
      if (off2 > r * r) continue;
      const mesh = detail?.mesh ?? this.freshMesh(c);
      if (!mesh && (along < 0 || off2 > proxy * proxy)) continue;
      const local = mesh && Gore12.budget ? this.hitMaterial : undefined;
      const t = mesh ? intersectSection(mesh, detail?.section, origin, dir, best, local, detail ? 0 : c.slot)
        : along - Math.sqrt(proxy * proxy - off2);
      if (mesh && t < 0) continue;
      if (t < best) {
        best = Math.max(0, t);
        this.hit = c;
        this.hitGeneration = local ? c.generation : -1;
      }
    }
    if (this.hitGeneration >= 0) this.hitPoint.copy(origin).addScaledVector(dir, best);
    return this.hit ? best : -1;
  }

  // Only reuse the last exact crossing in the same pose. A batch of
  // contacts may be gathered before any damage is delivered. A different
  // point, a recycled slot or a later pose must test the surface again.
  private hit: Chunk | null = null;
  private hitGeneration = -1;
  private readonly hitPoint = new THREE.Vector3();
  private readonly hitMaterial = new THREE.Vector3();

  /** The organ the last `raycastOrgan` found, as a thing to hand back to `burstHit`. */
  get organHit(): object | null {
    return this.hit;
  }

  /** Moderate hits can open a fresh or already fitted piece twice. The
   * terminal burst remains the fallback for forceful contacts, exhausted
   * material, cooked pieces, old saves and low detail. */
  burstHit(handle: unknown, dir: THREE.Vector3, damage?: DamageInfo, point?: THREE.Vector3): boolean {
    const c = handle as Chunk | null;
    if (!c || !ORGAN_SET.has(c.kind) || this.slots.get(c.kind)?.[c.slot] !== c) return false;
    if (!c.alive) return true;
    const view = c.detail;
    const local = c === this.hit && c.generation === this.hitGeneration && point?.equals(this.hitPoint)
      ? this.hitMaterial : undefined;
    this.hitGeneration = -1;
    if (Gore11.reopen && c.inertia && !c.dry && point && damage &&
        !damage.gib && (damage.type === 'bullet' || damage.type === 'pellet') && damage.amount > 0 && damage.amount < 90) {
      const strength = Math.min(1, damage.amount / 70);
      const shared = view ? undefined : this.freshMesh(c);
      const next = view?.section?.material ? reopenSection(view.mesh, view.section, view.scale, point, dir, strength, local)
        : shared ? openLoose(shared, c.slot, SHAPE_ID[c.kind as OrganKind], point, dir, strength, local) : undefined;
      if (next?.material) {
        c.inertia.section = next;
        c.inertia.mark(next.material);
        if (view) view.bind(next, this.meshes.get(c.kind)!, c.slot);
        else this.updateSections(0);
        c.detail?.flex?.disturb(dir, -1.7);
        c.wobV += 2.4;
        const kick = 0.64 + 1.6 * strength;
        this.kick(c, c.v.x + dir.x*kick, c.v.y + dir.y*kick + 0.43, c.v.z + dir.z*kick);
        this.ctx.fx.bloodHit(point, dir, 0.36 + 0.39*strength);
        return true;
      }
    }
    this.burst(c, dir);
    return true;
  }

  get bodies(): number {
    return this.live.length;
  }

  /** Pieces of a kind in the world, moving or lying still. For checks. */
  aliveOf(kind: ChunkKind): number {
    return this.kindAlive.get(kind) ?? 0;
  }

  /** Speed of the fastest piece in flight. For checks. */
  get fastest(): number {
    let top = 0;
    for (let i = 0; i < this.live.length; i++) top = Math.max(top, this.live[i]!.speed);
    return top;
  }

  clear(): void {
    if (!this.ready) return;
    this.hit = null;
    this.hitGeneration = -1;
    this.heldChunks.length = 0;
    if (this.ctx.render.wetFocus) this.ctx.render.wetFocus.w = 0;
    // In slot order, as before the alive list: the order bodies leave the physics world sets the order the next ones get, and
    // so how later ragdolls settle (src/gore/weight.test.ts at the default seed).
    for (const c of this.all) if (c.alive) this.retire(c);
    for (const kind of this.cutSkins.keys()) this.releaseSkin(kind);
    this.ghosts.length = 0;
    this.organContacts?.clear();
    this.nextSlosh = 0;
    for (const kind of this.shadowKinds) {
      const mesh = this.meshes.get(kind);
      if (mesh) mesh.castShadow = false;
    }
    this.shadowKinds.length = 0;
    this.shadowSet.clear();
    this.flewAt.clear();
    for (const kind of this.meshes.keys()) this.ring.set(kind, 0);
    this.high.clear();
    this.share();
    this.dismissed = -Infinity;
  }

  /** Every piece lying still shrinks away now: the floor is being cleared, in sight, with nothing popping. */
  dismiss(): void {
    this.dismissed = this.ctx.time.elapsed;
  }

  /** The "Mess" setting lowered the share: what lies past the new end of each kind's room goes. */
  trim(): void {
    if (!this.ready) return;
    const room = ChunkTuning.capacity as Partial<Record<ChunkKind, number>>;
    for (let i = this.aliveList.length - 1; i >= 0; i--) {
      const c = this.aliveList[i]!;
      const cap = room[c.kind];
      if (cap !== undefined && c.slot >= Math.max(1, Math.round(cap * ChunkTuning.share))) this.retire(c);
    }
    this.share();
  }

  /**
   * The draw of each common kind runs as far as the last slot it has ever used, and no further than the share in use: the
   * rest of its room costs nothing. (Every instance in a draw is worked through twice a frame, once for its shadow,
   * whether or not there is a piece in it.)
   */
  private share(): void {
    this.shared = ChunkTuning.share;
    const room = ChunkTuning.capacity as Partial<Record<ChunkKind, number>>;
    for (const [kind, mesh] of this.meshes) {
      const cap = room[kind];
      if (cap !== undefined) {
        const count = Math.min(Math.max(1, Math.round(cap * ChunkTuning.share)), this.high.get(kind) ?? 0);
        mesh.count = count > 0 ? count : this.drawn.has(kind) ? 0 : 1;
        if (count === 0 && this.drawn.has(kind)) mesh.visible = false;
      }
    }
  }

  /**
   * Someone walked into the pieces lying at `at`: each still one within `radius` is given its body back and knocked away
   * along `vx, vz`, a few a call. Organs are left alone: they answer a foot themselves (they roll, and burst underfoot).
   */
  shove(at: THREE.Vector3, radius: number, vx: number, vz: number): number {
    if (!this.ready || this.aliveList.length === 0) return 0;
    let kicked = 0;
    const alive = this.aliveList;
    const speed = Math.hypot(vx, vz);
    const radius2 = radius * radius;
    for (let i = 0; i < alive.length && kicked < 3; i++) {
      const c = alive[i]!;
      if (c.body || c.restedAt < 0 || ORGAN_SET.has(c.kind)) continue;
      const dx = c.p.x - at.x;
      const dz = c.p.z - at.z;
      if (dx * dx + dz * dz > radius2 || c.p.y < at.y - 0.3 || c.p.y > at.y + 1.2) continue;
      if (this.live.length >= ChunkTuning.maxBodies) break;
      const d = Math.hypot(dx, dz) || 1;
      // Away from the foot and along the stride, and up a little: a kick, at most a few metres a second.
      const k = Math.min(4.5, 1 + speed * 0.45);
      this.kick(c, (dx / d) * k * 0.5 + (vx / (speed || 1)) * k * 0.6, 1 + Math.random() * 1.2, (dz / d) * k * 0.5 + (vz / (speed || 1)) * k * 0.6);
      kicked++;
    }
    return kicked;
  }
}

/** Velocity helper shared by bursts: a direction plus a little scatter. */
export function scatter(dir: THREE.Vector3, speed: number, jitter: number, up: number, out: THREE.Vector3): THREE.Vector3 {
  return out.set(
    dir.x * speed + (Math.random() - 0.5) * 2 * jitter,
    dir.y * speed + Math.random() * up,
    dir.z * speed + (Math.random() - 0.5) * 2 * jitter,
  );
}

