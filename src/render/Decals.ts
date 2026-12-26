import * as THREE from 'three';
import { DevFlags } from '../core/devflags';
import { Gore6 } from '../core/gore6';
import { mulberry32 } from '../core/math';
import { BED_ARCHIVE, BED_COUNT, BED_SIZE, type PoolField } from './poolField';
import type { DecalSound } from './decalSound';
import type { CraterSet, CraterTier, DecalKind, DecalSystem } from '../core/contracts';
import type { MaterialPatcher, ShaderHook } from './materials/patch';
import type { BakedSet } from './materials/TextureBaker';
import { BloodMap, TILES } from './BloodMap';
import { joinPools, POOL_WET_SECONDS, WAKE_COUNT, WAKE_SECONDS } from './poolFlow';
import { SCORCH_TILES, ScorchMap } from './ScorchMap';
import { CRATER_ATLAS } from './craterAtlas';
import { CRATER_CAPACITY, CRATER_CELLS, CRATER_DEPTH, CRATER_TIERS, CraterPool } from './craters';
import {
  ArmourMark, BIG_CELLS, BIG_ROOT, CELL, CELL_COUNT, DRAG_ASPECT, Flag, KIND_CELLS, chooseSplat, flagOf, flipsOf, isBloodCell, lipOf, printThin, type BigKind, type SplatHow,
} from './decalSheet';
import {
  DECAL_FRAG_MAIN, DECAL_FRAG_PARS, DECAL_LIGHT, DECAL_METALNESS, DECAL_NORMAL, DECAL_ROUGHNESS, DECAL_VERT_MAIN, DECAL_VERT_PARS,
} from './decalShader.glsl';

// Three creates two UUIDs per texture from Math.random. Keep allocation
// synchronous and isolated so this option cannot perturb a seeded run.
const fieldIds = mulberry32(0x62af7e13);
function poolTexture(): THREE.DataTexture {
  const previous = Math.random;
  try {
    Math.random = fieldIds;
    const height = BED_SIZE * (BED_COUNT + BED_ARCHIVE);
    return new THREE.DataTexture(new Uint8Array(BED_SIZE * height * 2), BED_SIZE, height, THREE.RGFormat);
  } finally { Math.random = previous; }
}

const _contact = new THREE.Vector3();
const _across = new THREE.Vector3();
const _stamp = new THREE.Vector3();
const _stampAxis = new THREE.Vector3();
const _stampSide = new THREE.Vector3();

interface ContactSupport {
  readonly display?: THREE.Matrix4;
  readonly matrixWorld: THREE.Matrix4;
  readonly inverse: THREE.Matrix4;
  readonly live: boolean;
  readonly revision: number;
}

/**
 * The decal buffer is one instanced mesh and one draw call, cut into rings by kind. Each ring is a stretch of the buffer
 * with its own cursor, so a kind only ever overwrites its own oldest: bullet holes cannot erase blood, and a few big
 * stains cannot be pushed out by a thousand small ones. The order here is the order they are drawn in, bottom first:
 *
 * - `scorchFloor`: persistent charred floor & ash tiles (`ScorchMap`, sixteen quads). Under blood so gore stays vivid on charred ground.
 * - `crater`: the marks blasts leave (`crater`, `craters.ts`), pictures from their own atlas. Its slots are the pool's, not a
 *   ring's: marks fade out oldest first, and a repeat hit refreshes a mark in place.
 * - `floor`: the tiles of old dried blood (`BloodMap`, sixteen quads). Not a ring to write to: the map moves them.
 * - `scorch`: burns. Under everything but those, so the blood of the man a rocket killed lands on the burn and not beneath it.
 * - `big`: large stains laid for coverage (a burst under a gib, a fan along a shot). Few, and kept longest.
 * - `blood`: every small stain, smear, run and pool. The detail on top of the big ones.
 * - `mark`: holes, exit craters, cracks and cuts. On top: a round into a bloody wall still leaves its hole.
 * - `armour`: rounds on plates and helmets (`addArmourMark`), each carried in its piece's own space. A ring of its own so
 *   a wall of bullet holes cannot wipe the marks off a man's armour, and so moving pieces upload only this stretch.
 *
 * `capacity` is the room each ring has in the buffer and never changes. `limit` (`setLimit`, the "Mess" setting) is how
 * much of it is in use.
 */
export type DecalRing = 'scorchFloor' | 'crater' | 'floor' | 'scorch' | 'big' | 'blood' | 'mark' | 'armour';
export const DECAL_RINGS: readonly DecalRing[] = ['scorchFloor', 'crater', 'floor', 'scorch', 'big', 'blood', 'mark', 'armour'];
export const RING_CAPACITY: Readonly<Record<DecalRing, number>> = {
  scorchFloor: SCORCH_TILES, crater: CRATER_CAPACITY, floor: TILES, scorch: 256, big: 256, blood: 12288, mark: 1536, armour: 640,
};
/** The most marks one armour piece keeps, and one body over all its pieces (as many as its skin keeps wounds). The oldest gives way. */
export const ARMOUR_MARKS_PIECE = 12;
export const ARMOUR_MARKS_BODY = 32;

/** One plate or helmet carrying marks, and the slots of the `armour` ring that are its own, oldest first. */
interface ArmourAnchor {
  readonly object: THREE.Object3D;
  /** The body it belongs to, for `ARMOUR_MARKS_BODY`. */
  readonly owner: object;
  readonly version: number;
  readonly slots: number[];
  /** The piece's world matrix the slots were last written from: a piece that has not moved costs one compare. */
  readonly world: Float64Array;
  shown: boolean;
}
/** Which ring a kind lives in. A new kind needs a row here and in `KIND_CELLS` (`decalSheet.ts`). */
export const RING_OF: Readonly<Record<DecalKind, DecalRing>> = {
  bullet: 'mark',
  bulletMetal: 'mark',
  bulletDent: 'mark',
  bulletWood: 'mark',
  bulletGlass: 'mark',
  bulletDirt: 'mark',
  exit: 'mark',
  slash: 'mark',
  crack: 'mark',
  scorch: 'scorch',
  soot: 'scorch',
  grease: 'scorch',
  blood: 'blood',
  bloodPool: 'blood',
  bloodSmear: 'blood',
};
/** Every slot in the buffer, all rings together. */
export const MAX_DECALS = DECAL_RINGS.reduce((n, r) => n + RING_CAPACITY[r], 0);

/**
 * One decal that is about to be overwritten by a newer one of its ring (never called by `clear`). `matrices` holds 16
 * floats a slot from `slot * 16` (the quad's two edges, its normal and its place, as columns) and `data` 4 from
 * `slot * 4` (what each of the four is: the top of `decalShader.glsl.ts`). Read them now: the slot is rewritten as
 * soon as this returns. This is where old blood can be drawn into a floor texture before it goes.
 */
export type DecalRetire = (ring: DecalRing, matrices: Float32Array, data: Float32Array, slot: number) => void;

/**
 * A soaked spot stops spending slots. The floor is cut into cells of `SOAK_CELL` metres, and each remembers how much blood
 * lies in it, in layers (the area of its stains over its own area, at about half a quad's area of ink each). Once a cell
 * holds `Decals.soak` layers, a new small stain there takes the place of the oldest stain it remembers in that cell
 * instead of a new slot: the spot stays freshly wet, the ring stops filling from one place, and the layers drawn over any
 * one spot stop growing. That last is what stacked decals cost: 0.006 ms a full-screen layer on the development machine,
 * about 0.07 on a laptop (docs/notes/gore.md, "The mess: measured budgets").
 */
export const SOAK_CELL = 0.5;
const SOAK_INK = 0.5;
/** The most a stain may add to its cell, in layers, and still count as small: a quad half a metre on a side. */
const SOAK_SMALL = 0.5;
/** Slots a cell remembers, to give back when it is soaked. */
const SOAK_MEMORY = 6;
interface SoakCell {
  layers: number;
  /** The last slots written in this cell, a small ring. */
  readonly slots: Int32Array;
  at: number;
  n: number;
}

interface RingState {
  readonly name: DecalRing;
  /** First slot in the buffer. */
  readonly base: number;
  readonly capacity: number;
  /** Slots in use, at most `capacity`. */
  limit: number;
  /** Next slot to write, 0..limit-1, from `base`. */
  cursor: number;
  /** Slots that hold a decal. */
  live: number;
  /** Decals overwritten since the last `clear`. */
  retired: number;
  dirtyStart: number;
  dirtyCount: number;
  /** Slots from `base` to send whole on the next upload: they were emptied by `clear` or a lowered limit. */
  flush: number;
  /** Matrix-only slots from `base` to upload (moved/hidden armour or attached marks). */
  flushMat: number;
}

const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const anchorVersion = new WeakMap<THREE.Object3D, number>();
const _attachedMatrix = new THREE.Matrix4();
const _local = new THREE.Matrix4();

/** The prop is about to be reused on another body. Its old marks leave with the previous body. */
export function clearDecalAnchor(object: THREE.Object3D): void {
  if (anchorVersion.has(object)) anchorVersion.set(object, anchorVersion.get(object)! + 1);
}
/** A wall stain this big (quad edge, m) or bigger can start a run down the wall, and is sure to from `RUN_SURE`. */
const RUN_FROM = 0.16;
const RUN_SURE = 0.6;
/** A surface counts as a wall for runs while its normal is this flat. */
const RUN_WALL = 0.55;

declare module '../core/contracts' {
  interface DecalSystem {
    /** Draw only marks older than the first contact in a bullet replay. */
    readonly markSequence?: number;
    replayMarks?(through?: number): void;
    /**
     * A drop of blood arriving at `velocity`: elongated along its travel, by as much as the angle of
     * impact says, with its tail pointing the way it was going. `size` is the edge of the quad a round stain of that
     * much blood gets. `how` is what made it, where that changes the shape: a `mist` of fine specks, or a pattern laid
     * along the travel (`cast`: a line of drops off a swung blade; `arc`: an arterial wave; `trail`: drips under a
     * walking man), which is `size` long.
     */
    splat(position: THREE.Vector3, normal: THREE.Vector3, size: number, velocity: THREE.Vector3,
      how?: SplatHow, wide?: number, random?: () => number): void;
    /**
     * Blood running down a wall from `position`, as wide as a stain of `size` would feed. Grows downward over a second
     * or two. Does nothing on a floor or ceiling. `splat` calls it by itself for big enough wall stains.
     */
    run(position: THREE.Vector3, normal: THREE.Vector3, size: number): void;
    /**
     * A round's mark on a plate or a helmet (`ArmourMark`: a dent, a punched dent, a crater, a lead splash, a scorch),
     * `point` and `normal` in the piece's own space and `size` in its units. It rides the piece wherever it goes, and is
     * gone when the piece is hidden or given to another body (`clearDecalAnchor`). `owner` is the body, for the caps.
     */
    addArmourMark?(object: THREE.Object3D, owner: object, point: THREE.Vector3, normal: THREE.Vector3, size: number, mark: ArmourMark, along?: THREE.Vector3): void;
    /**
     * One big composition, `size` metres across (a `drag` is that long and two fifths as wide): the coverage a violent
     * event leaves at once, in one decal where dozens of small stains used to stand. `dir` turns it: a `fan` and a
     * `drag` start at `position` and run along it, a lopsided `burst` or `ring` throws most that way. A `sheet` on a
     * wall always hangs with its runs down. The small traced drops still land on top of it and past its edge.
     * It goes in the `big` ring, which is small and kept longest; `minor` (a single round's mark, laid many times a
     * second) puts it with the small stains instead.
     */
    big(kind: BigKind, position: THREE.Vector3, normal: THREE.Vector3, size: number, dir?: THREE.Vector3, minor?: boolean, random?: () => number): void;
    /**
     * A boot print `size` metres long, toe along `dir`, the left foot's or the right's. `fade` 0..1 is how much of the
     * blood had gone from the sole: the lugs thin out and drop away.
     */
    print(position: THREE.Vector3, normal: THREE.Vector3, size: number, dir: THREE.Vector3, left: boolean, fade: number, seed?: number): void;
    /** A smear (`bloodSmear`) with less blood in it: `thin` 0.5 is as drawn, 1 the faintest. */
    wipe(position: THREE.Vector3, normal: THREE.Vector3, size: number, rotation: number, thin: number, random?: () => number): void;
    /**
     * Places one cohesive pour-off or death pool (`CELL.pool`, `Flag.Blood`) of visible `diameter` metres and returns
     * an opaque handle for `updatePool` so the same single decal slot grows and refreshes wetness in-place without stacking.
     * `aspect` elongates the major axis (used for body-aligned death pools); `style === 'death'` selects the multi-lobed
     * non-rippling death pool outline. A quiet seed also suppresses sound and
     * connections. A local random source alone keeps both.
     */
    placePool?(
      position: THREE.Vector3,
      normal: THREE.Vector3,
      diameter: number,
      rotation?: number,
      aspect?: number,
      style?: 'pour' | 'death',
      quietSeed?: number,
      random?: () => number,
    ): number;
    /** Preserve a static reservoir's last silhouette when its cells retire. */
    settlePool?(handle: number): void;
    /** Same handle throughout a moving local pool's lifetime. No position
     * checks ownership, a zero length hides the slot on support removal. */
    shapePool?(handle: number, p?: THREE.Vector3, n?: THREE.Vector3, axis?: THREE.Vector3,
      length?: number, width?: number, strike?: boolean, pull?: number, field?: PoolField, transient?: boolean): boolean;
    /**
     * Resizes an existing pool in-place to `diameter` metres and refreshes its wetness timestamp `wetTime`.
     * Set `ripple = true` only when a drop or stream lands inside an existing pour pool; death pools never ripple.
     * Returns false if the slot was cleared or retired by ring wrap.
     */
    updatePool?(handle: number, diameter: number, wetTime: number, ripple?: boolean): boolean;
    /** One wet foot plant or sliding contact, in world space. */
    disturbPool?(x: number, y: number, z: number, fx: number, fz: number, sliding: boolean): void;
    /** Contact extent in metres. Use local coordinates for a visible rotating wheel. */
    rub?(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, length: number, width: number, ink: number,
      support: ContactSupport | THREE.Object3D | null, broken: boolean): void;
    tireMark?(point: THREE.Vector3, normal: THREE.Vector3, dx: number, dz: number, width: number, fade: number): void;
    /** A loaded glove (+1 left, -1 right) or cloth (0). Movement runs along the surface tangent. */
    contact?(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, travel: number, ink: number, side: number, support: ContactSupport | null): void;
    bead?(point: THREE.Vector3, normal: THREE.Vector3, size: number, seed: number): void;
    /** Film along a measured tangent. A wall run defaults to straight down. */
    runoff?(point: THREE.Vector3, normal: THREE.Vector3, length: number, width: number, seed: number, along?: THREE.Vector3): void;
    plateScrape?(point: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3, length: number): void;
  }
}

/**
 * Surface-aligned quads in one instanced draw, lit by the same patched PBR as the world.
 * Each ring (see `DECAL_RINGS`) overwrites its own oldest first, and only the ranges touched since the last frame are uploaded.
 */
export class Decals implements DecalSystem {
  readonly mesh: THREE.InstancedMesh;
  private readonly extra: THREE.InstancedBufferAttribute;
  private readonly matrices: Float32Array;
  private readonly data: Float32Array;
  private readonly rings: RingState[] = [];
  private readonly ringOf = {} as Record<DecalKind, RingState>;
  /** Called for a decal about to be overwritten. See `DecalRetire`. */
  onRetire: DecalRetire | null = null;
  /** Layers of blood a cell of floor holds before a new small stain there replaces an old one. 0: no limit. See `SoakCell`. */
  soak = 14;
  /** Small stains that took an old one's place on a soaked spot, since the last clear. */
  soaked = 0;
  private readonly cells = new Map<number, SoakCell>();
  /** Per slot of the blood ring: the cell it was counted in (0: none) and the layers it added there. */
  private readonly slotCell: Float64Array;
  private readonly slotLayers: Float32Array;
  /** Per slot of the blood ring: non-zero generation tag for active in-place growing pour pools (`placePool` / `updatePool`). */
  private readonly poolGen = new Uint32Array(RING_CAPACITY.blood);
  private poolGenSeq = 0;
  private readonly poolFlow = DevFlags.poolFlow;
  private readonly beds = this.poolFlow && Gore6.liquid && DevFlags.liquidSheets
    ? poolTexture() : null;
  private readonly oldBeds = new Int32Array(BED_ARCHIVE);
  private archiveAt = 0;
  private readonly recentPools = new Int32Array(40).fill(-1);
  private poolCursor = 0;
  private readonly wakes = Array.from({ length: WAKE_COUNT }, () => new THREE.Vector4(0, 0, 0, 0));
  private readonly wakeDirs = Array.from({ length: WAKE_COUNT }, () => new THREE.Vector2());
  private readonly wakeUntil = { value: 0 };
  private wakeCursor = 0;
  private readonly bloodRing: RingState;
  /** Slots rewritten out of turn since the last upload (a soaked spot's or growing pour pool's), each sent as a range of its own. */
  private readonly loose = new Int32Array(48);
  private looseCount = 0;
  /** Slots whose instanceMatrix moved without changing `extra` (armour/attached marks). */
  private readonly looseMat = new Int32Array(64);
  private looseMatCount = 0;
  private readonly attached = new Map<number, { object: THREE.Object3D | ContactSupport; version: number; local: THREE.Matrix4 }>();
  private readonly armourRing: RingState;
  private readonly anchors = new Map<THREE.Object3D, ArmourAnchor>();
  /** Per slot of the armour ring: its anchor, its matrix in the piece's space, and when it was laid (for the oldest). */
  private readonly armourOf: (ArmourAnchor | null)[] = new Array<ArmourAnchor | null>(RING_CAPACITY.armour).fill(null);
  private readonly armourLocal = new Float32Array(RING_CAPACITY.armour * 16);
  private readonly armourAge = new Float64Array(RING_CAPACITY.armour);
  private armourCount = 0;
  /** Old blood kept in floor tiles once its decal is gone. */
  readonly floor: BloodMap;
  /** Persistent charred floor & ash tiles stamped by wildfires, blasts, and burning structures. */
  readonly scorchFloor: ScorchMap;
  private now = 0;
  private sequence = 0;
  private readonly written = new Uint32Array(MAX_DECALS);
  private readonly held: { slot: number; ring: RingState }[] = [];

  get markSequence(): number { return this.sequence; }

  /** The world is frozen in flight. The vertex shader already skips empty
   * slots. Hold the new ones for the approach and restore before simulation
   * resumes, including on skip. Older marks can share their exact timestamp. */
  replayMarks(through?: number): void {
    for (const { slot, ring } of this.held) {
      this.matrices[slot * 16 + 15] = 1;
      this.markLooseMat(slot, ring);
    }
    this.held.length = 0;
    if (through === undefined || through === this.sequence) return;
    for (const r of this.rings) {
      for (let i = r.base; i < r.base + r.live; i++) {
        if (this.written[i] <= through || !this.matrices[i * 16 + 15]) continue;
        this.held.push({ slot: i, ring: r });
        this.matrices[i * 16 + 15] = 0;
        this.markLooseMat(i, r);
      }
    }
  }

  private readonly fade = { value: 1 };
  /** Seconds a fade to nothing takes, 0 when none is running, and the world time it started. */
  private fading = 0;
  private fadeFrom = 0;
  private readonly time = { value: 0 };
  private readonly proj = { value: new THREE.Vector2() };
  private readonly depth: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly sheetA: THREE.IUniform<THREE.Texture | null> = { value: null };
  private readonly sheetS: THREE.IUniform<THREE.Texture | null> = { value: null };
  /** The crater atlas (`setCraterAtlas`); a clear texel until it has loaded. */
  private readonly craterMap: THREE.IUniform<THREE.Texture>;
  /** The marks blasts leave: which slot of the `crater` ring each takes (`craters.ts`). */
  readonly craters = new CraterPool(CRATER_CAPACITY);
  private readonly craterRing: RingState;
  private readonly swept = new Int32Array(CRATER_CAPACITY);
  /** Marks that have started fading since the buffer last heard: their fade times are sent with the next upload. */
  private craterDirty = false;

  /**
   * The decal sheet baked again at another size (a quality change): every decal already down is drawn from the new one
   * on the next frame, since a decal holds a cell's number and not its pixels. The caller frees the old sheet.
   */
  /** The crater atlas, once loaded (or swapped for the other size on a quality change). The caller frees the old one. */
  setCraterAtlas(texture: THREE.Texture): void {
    this.craterMap.value = texture;
  }

  setAtlas(atlas: BakedSet): void {
    this.sheetA.value = atlas.albedo;
    this.sheetS.value = atlas.surface;
    this.floor.setSheet(atlas.albedo);
  }

  onSpawn?: DecalSound;

  constructor(patcher: MaterialPatcher, atlas: BakedSet) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    this.extra = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS * 4), 4);
    this.extra.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aDecal', this.extra);
    const material = new THREE.MeshStandardMaterial({
      name: 'decals', roughness: 1, metalness: 1, transparent: true, depthWrite: false, depthTest: false,
      // Leaves destination alpha alone: it holds the floor's reflectivity, and wet stays wet under blood.
      blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    });
    if (DevFlags.plateWear && DevFlags.armourMarks) material.defines = { ...material.defines, OP2_PLATE_WEAR: 1 };
    if (DevFlags.wetLandings) material.defines = { ...material.defines, OP2_WET_LANDINGS: 1 };
    if (this.poolFlow) material.defines = { ...material.defines, OP2_POOL_FLOW: 1 };
    if (this.beds) {
      material.defines = { ...material.defines, OP2_POOL_FIELD: 1 };
      this.beds.minFilter = this.beds.magFilter = THREE.LinearFilter;
      this.beds.needsUpdate = true;
      material.addEventListener('dispose', () => this.beds!.dispose());
    }
    const bloodMap: THREE.IUniform<THREE.Texture | null> = { value: null };
    const scorchMap: THREE.IUniform<THREE.Texture | null> = { value: null };
    this.sheetA.value = atlas.albedo;
    this.sheetS.value = atlas.surface;
    const clear = new THREE.DataTexture(new Uint8Array(4), 1, 1);
    clear.needsUpdate = true;
    this.craterMap = { value: clear };
    const craterRects = CRATER_ATLAS.rects.map(r => new THREE.Vector4(r[0], r[1], r[2], r[3]));
    const own = {
      opDecalA: this.sheetA, opDecalS: this.sheetS, opBloodMap: bloodMap, opScorchMap: scorchMap, opDepth: this.depth, opProj: this.proj,
      opWorldTime: this.time, opFade: this.fade, opCraterA: this.craterMap, opCraterRect: { value: craterRects },
      opPoolField: { value: this.beds },
      opPoolWake: { value: this.wakes }, opPoolDir: { value: this.wakeDirs }, opWakeUntil: this.wakeUntil,
    };
    const hook: ShaderHook = shader => {
      Object.assign(shader.uniforms, own);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${DECAL_VERT_PARS}`)
        .replace('#include <uv_vertex>', `#include <uv_vertex>\n${DECAL_VERT_MAIN}`);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${DECAL_FRAG_PARS}\nuniform float opFade;`)
        // The whole layer fades as one when the floor is being cleared (`fadeOut`).
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= opFade;')
        .replace('#include <map_fragment>', DECAL_FRAG_MAIN)
        .replace('#include <roughnessmap_fragment>', DECAL_ROUGHNESS)
        .replace('#include <metalnessmap_fragment>', DECAL_METALNESS)
        .replace('#include <normal_fragment_maps>', DECAL_NORMAL)
        .replace('#include <lights_fragment_end>', DECAL_LIGHT);
    };
    patcher.apply(material, hook, 'decals');
    this.mesh = new THREE.InstancedMesh(geometry, material, MAX_DECALS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
    this.mesh.renderOrder = -10;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.updateMatrix();
    this.matrices = this.mesh.instanceMatrix.array as Float32Array;
    this.data = this.extra.array as Float32Array;
    // An empty slot is a quad of no size (all zeros), so the draw can run to the last slot in use without drawing it.
    this.matrices.fill(0);
    let base = 0;
    for (const name of DECAL_RINGS) {
      const capacity = RING_CAPACITY[name];
      this.rings.push({ name, base, capacity, limit: capacity, cursor: 0, live: 0, retired: 0, dirtyStart: -1, dirtyCount: 0, flush: 0, flushMat: 0 });
      base += capacity;
    }
    for (const kind of Object.keys(RING_OF) as DecalKind[]) this.ringOf[kind] = this.rings[DECAL_RINGS.indexOf(RING_OF[kind])]!;
    this.bloodRing = this.ring('blood');
    this.armourRing = this.ring('armour');
    this.craterRing = this.ring('crater');
    this.craterRing.live = 0;
    this.slotCell = new Float64Array(RING_CAPACITY.blood);
    this.slotLayers = new Float32Array(RING_CAPACITY.blood);
    const blood = [this.ring('big'), this.ring('blood')];
    const ranges: [number, number][] = [[0, 0], [0, 0]];
    this.floor = new BloodMap({
      matrices: this.matrices,
      data: this.data,
      now: () => this.now,
      ranges: () => {
        blood.forEach((r, i) => {
          ranges[i]![0] = r.base;
          ranges[i]![1] = r.live;
        });
        return ranges;
      },
      tile: (i, x, y, z, span) => this.tile(i, x, y, z, span),
    }, atlas.albedo, MAX_DECALS);
    bloodMap.value = this.floor.texture;
    this.scorchFloor = new ScorchMap({
      now: () => this.now,
      tile: (i, x, y, z, span) => this.scorchTile(i, x, y, z, span),
    });
    scorchMap.value = this.scorchFloor.texture;
  }

  /**
   * Shows floor tile `i` as a quad of `span` metres centred on (x, y, z), or hides it (`span` 0). Its edges run along
   * world +X and -Z, so it faces up; mirrored in Y, so the tile's rows run along +Z as the map draws them.
   */
  private tile(i: number, x: number, y: number, z: number, span: number): void {
    const r = this.ring('floor');
    const slot = r.base + i;
    const o = slot * 16;
    const m = this.matrices;
    m.fill(0, o, o + 16);
    if (span > 0) {
      m[o] = span;
      m[o + 6] = -span;
      m[o + 9] = 1;
      m[o + 12] = x;
      m[o + 13] = y + 0.001;
      m[o + 14] = z;
      m[o + 15] = 1;
    }
    const d = slot * 4;
    this.data[d] = i;
    // Dry for as long as anyone can remember.
    this.data[d + 1] = -1e6;
    this.data[d + 2] = Flag.Floor + 16;
    this.data[d + 3] = 0;
    r.live = r.limit;
    r.flush = r.limit;
    const end = r.base + r.live;
    if (end > this.mesh.count) this.mesh.count = end;
  }

  private scorchTile(i: number, x: number, y: number, z: number, span: number): void {
    const r = this.ring('scorchFloor');
    const slot = r.base + i;
    const o = slot * 16;
    const m = this.matrices;
    m.fill(0, o, o + 16);
    if (span > 0) {
      m[o] = span;
      m[o + 6] = -span;
      m[o + 9] = 1;
      m[o + 12] = x;
      m[o + 13] = y + 0.0005;
      m[o + 14] = z;
      m[o + 15] = 1;
    }
    const d = slot * 4;
    this.data[d] = i;
    this.data[d + 1] = -1e6;
    this.data[d + 2] = Flag.ScorchFloor + 16;
    this.data[d + 3] = 0;
    r.live = r.limit;
    r.flush = r.limit;
    const end = r.base + r.live;
    if (end > this.mesh.count) this.mesh.count = end;
  }

  stampScorchFloor(x: number, y: number, z: number, radius: number, strength = 0.85, ash = false): void {
    if (this.scorchFloor.stamp(x, y, z, radius, strength, ash ? 0.72 : 0.18)) {
      this.onSpawn?.('soot', _contact.set(x, y, z));
    }
  }

  /** A cell's key from a point in the world: half-metre cells, a metre high, so a floor above is its own. Never 0. */
  private cellKey(position: THREE.Vector3): number {
    const x = Math.floor(position.x / SOAK_CELL) + 4096;
    const z = Math.floor(position.z / SOAK_CELL) + 4096;
    const y = Math.floor(position.y) + 512;
    return (y * 8192 + x) * 8192 + z + 1;
  }

  /** Layers of blood counted at a point. For checks. */
  layersAt(position: THREE.Vector3): number {
    return this.cells.get(this.cellKey(position))?.layers ?? 0;
  }

  /** Takes a slot's blood back out of its cell's count: it is being overwritten or dropped. */
  private unsoak(slot: number): void {
    const key = this.slotCell[slot]!;
    if (key === 0) return;
    this.slotCell[slot] = 0;
    const cell = this.cells.get(key);
    if (!cell) return;
    cell.layers -= this.slotLayers[slot]!;
    if (cell.layers <= 1e-4) this.cells.delete(key);
  }

  /** How many decals a ring holds now. */
  live(ring: DecalRing): number {
    return this.ring(ring).live;
  }

  /** Decals in all rings together. `mesh.count` is not this: it is how far the draw runs. */
  get total(): number {
    let n = 0;
    for (const r of this.rings) n += r.live;
    return n;
  }

  /** A ring's first slot in the buffer. */
  base(ring: DecalRing): number {
    return this.ring(ring).base;
  }

  /** How many a ring may hold: `capacity` unless `setLimit` lowered it. */
  limit(ring: DecalRing): number {
    return this.ring(ring).limit;
  }

  /** Decals of a ring overwritten by newer ones since the last `clear`: 0 means nothing has been erased yet. */
  retired(ring: DecalRing): number {
    return this.ring(ring).retired;
  }

  /**
   * Sets how many slots of a ring are in use, 1 to its capacity. Lowering it drops what lay past the new end (without
   * `onRetire`: the player asked for less) and the ring goes on from its start.
   */
  setLimit(ring: DecalRing, limit: number): void {
    if (ring === 'crater') {
      this.setCraterLimit(limit);
      return;
    }
    const r = this.ring(ring);
    const next = Math.max(1, Math.min(r.capacity, Math.floor(limit)));
    if (next === r.limit) return;
    if (r.live > next) {
      if (ring === 'mark') for (let i = next; i < r.live; i++) this.attached.delete(r.base + i);
      if (r === this.bloodRing) for (let i = next; i < r.live; i++) this.unsoak(i);
      this.matrices.fill(0, (r.base + next) * 16, (r.base + r.live) * 16);
      if (ring === 'blood' || ring === 'big') {
        for (let i = next; i < r.live; i++) this.floor.retire(r.base + i);
      }
      r.flush = Math.max(r.flush, r.live);
      r.live = next;
    }
    // A ring with room left always writes at its end; a full one that is given room goes on from there.
    if (r.cursor >= next || r.live < next) r.cursor = r.live % next;
    // Writes waiting to be sent were counted against the old limit: send the ring whole instead.
    if (r.dirtyCount > 0) {
      r.flush = Math.max(r.flush, r.limit);
      r.dirtyStart = -1;
      r.dirtyCount = 0;
    }
    r.limit = next;
  }

  private ring(name: DecalRing): RingState {
    return this.rings[DECAL_RINGS.indexOf(name)]!;
  }

  /** The draw covers every slot up to the last one in use. */
  private recount(): void {
    let end = 0;
    for (const r of this.rings) if (r.live > 0) end = r.base + r.live;
    this.mesh.count = end;
  }

  add(kind: DecalKind, position: THREE.Vector3, normal: THREE.Vector3, size: number, rotation?: number, random?: () => number): void {
    const next = random ?? Math.random;
    if (rotation === undefined) rotation = next() * Math.PI * 2;
    const [first, variants] = KIND_CELLS[kind];
    this.lay(this.ringOf[kind], first + Math.floor(next() * variants), flagOf(kind), position, normal, size, size, rotation, next);
    this.onSpawn?.(kind, position, size, !!random);
  }

  /** The existing metal impact decal, carried in the plate or helmet's own space. */
  addAttachedMetal(object: THREE.Object3D, point: THREE.Vector3, normal: THREE.Vector3, size: number): void {
    const r = this.ringOf.bulletMetal;
    const slot = r.base + r.cursor;
    this.lay(r, CELL.bulletMetal + 1, Flag.Mark, point, normal, size, size, Math.random() * Math.PI * 2);
    const version = anchorVersion.get(object) ?? 0;
    anchorVersion.set(object, version);
    const local = new THREE.Matrix4().fromArray(this.matrices, slot * 16);
    this.attached.set(slot, { object, version, local });
    _attachedMatrix.multiplyMatrices(object.matrixWorld, local).toArray(this.matrices, slot * 16);
    this.onSpawn?.('bulletMetal', _contact.copy(point).applyMatrix4(object.matrixWorld));
  }

  addArmourMark(object: THREE.Object3D, owner: object, point: THREE.Vector3, normal: THREE.Vector3, size: number, mark: ArmourMark, along?: THREE.Vector3): void {
    const r = this.armourRing;
    const version = anchorVersion.get(object) ?? 0;
    anchorVersion.set(object, version);
    let anchor = this.anchors.get(object);
    if (anchor && anchor.version !== version) {
      this.dropAnchor(anchor);
      anchor = undefined;
    }
    if (!anchor) {
      anchor = { object, owner, version, slots: [], world: new Float64Array(16), shown: false };
      this.anchors.set(object, anchor);
    }
    if (anchor.slots.length >= ARMOUR_MARKS_PIECE) this.dropArmourSlot(anchor, 0);
    else this.capBody(owner);
    const slot = r.base + r.cursor;
    const isScrape = mark === ArmourMark.scrape;
    let rot = (Math.random() - 0.5) * 0.5;
    if (along && along.lengthSq() > 1e-8) {
      const inv = 1 / Math.max(Math.hypot(normal.x, normal.y, normal.z), 1e-6);
      const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
      let tx: number, ty: number, tz: number;
      if (Math.abs(ny) < 0.9) {
        const l = 1 / Math.hypot(nz, nx);
        tx = nz * l;
        ty = 0;
        tz = -nx * l;
      } else {
        const l = 1 / Math.hypot(ny, nz);
        tx = 0;
        ty = -nz * l;
        tz = ny * l;
      }
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const ax = along.x * tx + along.y * ty + along.z * tz;
      const ay = along.x * bx + along.y * by + along.z * bz;
      if (ax * ax + ay * ay > 1e-8) rot = Math.atan2(ay, ax);
    }
    const long = isScrape ? size * 1.75 : size;
    const wide = isScrape ? size * 0.72 : size;
    // Upright, give or take (or aligned with the blade for scrapes), and mirrored only across: each mark is lit from above.
    this.lay(r, CELL.armour + mark, Flag.Mark, point, normal, long, wide, rot, undefined, 0.5, isScrape ? (Math.random() < 0.5 ? 2 : 0) : (Math.random() < 0.5 ? 1 : 0));
    const at = slot - r.base;
    this.armourOf[at] = anchor;
    this.armourAge[at] = ++this.armourCount;
    anchor.slots.push(slot);
    this.armourLocal.set(this.matrices.subarray(slot * 16, slot * 16 + 16), at * 16);
    // Written from the piece now; the next frame's pass finds it already in place unless the piece moves.
    anchor.world[0] = NaN;
    _attachedMatrix.multiplyMatrices(object.matrixWorld, _local.fromArray(this.armourLocal, at * 16)).toArray(this.matrices, slot * 16);
    const kind = isScrape ? 'slash' : mark === ArmourMark.scorch ? 'scorch' : 'bulletMetal';
    this.onSpawn?.(kind, _contact.copy(point).applyMatrix4(object.matrixWorld));
  }

  /** A body at `ARMOUR_MARKS_BODY` gives up its oldest mark on any piece. */
  private capBody(owner: object): void {
    let n = 0;
    let oldest: ArmourAnchor | null = null;
    let age = Infinity;
    for (const a of this.anchors.values()) {
      if (a.owner !== owner || a.slots.length === 0) continue;
      n += a.slots.length;
      const first = this.armourAge[a.slots[0]! - this.armourRing.base]!;
      if (first < age) {
        age = first;
        oldest = a;
      }
    }
    if (n >= ARMOUR_MARKS_BODY && oldest) this.dropArmourSlot(oldest, 0);
  }

  private markLooseMat(slot: number, r: RingState): void {
    if (this.looseMatCount < this.looseMat.length) this.looseMat[this.looseMatCount++] = slot;
    else r.flushMat = Math.max(r.flushMat, r.live);
  }

  private dropArmourSlot(anchor: ArmourAnchor, index: number): void {
    const slot = anchor.slots[index]!;
    anchor.slots.splice(index, 1);
    this.armourOf[slot - this.armourRing.base] = null;
    this.matrices.fill(0, slot * 16, slot * 16 + 16);
    this.markLooseMat(slot, this.armourRing);
  }

  private dropAnchor(anchor: ArmourAnchor): void {
    while (anchor.slots.length > 0) this.dropArmourSlot(anchor, anchor.slots.length - 1);
    this.anchors.delete(anchor.object);
  }

  /** The ring is about to write over `slot`: it leaves the piece that had it. */
  private unanchor(slot: number): void {
    const at = slot - this.armourRing.base;
    const anchor = this.armourOf[at];
    if (!anchor) return;
    this.armourOf[at] = null;
    const i = anchor.slots.indexOf(slot);
    if (i >= 0) anchor.slots.splice(i, 1);
  }

  /**
   * Every marked piece, once a frame: a piece given to another body loses its marks, a hidden one (shot off and gone, a
   * body packed into the far batch) draws none, and one that moved takes its marks with it. A piece standing still costs
   * one compare of its matrix.
   */
  private moveArmourMarks(): void {
    if (this.anchors.size === 0) return;
    const r = this.armourRing;
    for (const a of this.anchors.values()) {
      if (a.slots.length === 0 || a.version !== anchorVersion.get(a.object)) {
        this.dropAnchor(a);
        continue;
      }
      let root: THREE.Object3D | null = a.object;
      while (root && root.visible && !(root as THREE.Scene).isScene) root = root.parent;
      if (!root || !root.visible) {
        if (a.shown) {
          for (const slot of a.slots) {
            this.matrices.fill(0, slot * 16, slot * 16 + 16);
            this.markLooseMat(slot, r);
          }
          a.shown = false;
        }
        continue;
      }
      const e = a.object.matrixWorld.elements;
      const w = a.world;
      let same = a.shown;
      for (let k = 0; same && k < 16; k++) same = w[k] === e[k];
      if (same) continue;
      for (let k = 0; k < 16; k++) w[k] = e[k]!;
      a.shown = true;
      for (const slot of a.slots) {
        _attachedMatrix.multiplyMatrices(a.object.matrixWorld, _local.fromArray(this.armourLocal, (slot - r.base) * 16)).toArray(this.matrices, slot * 16);
        this.markLooseMat(slot, r);
      }
    }
  }

  private moveAttachedMarks(): void {
    if (this.attached.size === 0) return;
    const r = this.ringOf.bulletMetal;
    for (const [slot, mark] of this.attached) {
      let stale: boolean, shown: boolean;
      if ('live' in mark.object) {
        stale = !mark.object.live;
        if (!stale && mark.version === mark.object.revision) continue;
        mark.version = mark.object.revision;
        shown = !stale;
      } else {
        stale = mark.version !== anchorVersion.get(mark.object);
        let root: THREE.Object3D | null = mark.object;
        while (root && root.visible && !(root as THREE.Scene).isScene) root = root.parent;
        shown = !!root?.visible;
      }
      const offset = slot * 16;
      if (stale || !shown) {
        if (stale) this.attached.delete(slot);
        if (this.matrices[offset + 15] === 0) continue;
        this.matrices.fill(0, offset, offset + 16);
      } else {
        const matrix = 'live' in mark.object ? mark.object.display ?? mark.object.matrixWorld : mark.object.matrixWorld;
        _attachedMatrix.multiplyMatrices(matrix, mark.local);
        const te = _attachedMatrix.elements;
        let same = true;
        for (let k = 0; k < 16; k++) {
          if (Math.fround(te[k]!) !== this.matrices[offset + k]) {
            same = false;
            break;
          }
        }
        if (same) continue;
        _attachedMatrix.toArray(this.matrices, offset);
      }
      this.markLooseMat(slot, r);
    }
  }

  /** How many cells the sheet has. */
  readonly cellCount = CELL_COUNT;

  /** One named cell of the sheet, `age` seconds old. For the sheet's own pictures and tests. */
  stamp(cell: number, position: THREE.Vector3, normal: THREE.Vector3, size: number, rotation = 0, age = 0, thin = 0.5): void {
    const flag = isBloodCell(cell) ? Flag.Blood : Flag.Mark;
    const now = this.now;
    this.now = now - age;
    const ring = cell >= CELL.scorch ? 'scorch' : flag === Flag.Mark ? 'mark' : cell >= CELL.burst ? 'big' : 'blood';
    this.lay(this.ring(ring), cell, flag, position, normal, size, size, rotation, undefined, thin, 0);
    this.now = now;
  }

  /** A quad of `wide` by `long` lying on the surface, its +X turned `rotation` from the surface's own tangent. */
  private lay(
    r: RingState, cell: number, flag: Flag, position: THREE.Vector3, normal: THREE.Vector3, long: number, wide: number, rotation: number,
    random = Math.random, thin = 0.42 + random() * 0.16, flips = -1, seed?: number,
  ): void {
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    // Tangent from whichever world axis is least aligned with the normal.
    let tx: number, ty: number, tz: number;
    if (Math.abs(ny) < 0.9) {
      const l = 1 / Math.hypot(nz, nx);
      tx = nz * l;
      ty = 0;
      tz = -nx * l;
    } else {
      const l = 1 / Math.hypot(ny, nz);
      tx = 0;
      ty = -nz * l;
      tz = ny * l;
    }
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    this.write(
      r, cell, flag, position, nx, ny, nz,
      (tx * c + bx * s) * long, (ty * c + by * s) * long, (tz * c + bz * s) * long,
      (-tx * s + bx * c) * wide, (-ty * s + by * c) * wide, (-tz * s + bz * c) * wide,
      lipOf(cell, Math.min(long, wide)), random, thin, flips, seed,
    );
  }

  /** How many marks blasts may leave before the oldest fade (the quality preset's `craters`). */
  setCraterLimit(limit: number): void {
    const p = this.craters;
    const before = p.high;
    p.setLimit(limit, this.now);
    if (p.high < before) this.matrices.fill(0, (this.craterRing.base + p.high) * 16, (this.craterRing.base + before) * 16);
    this.craterRing.limit = p.limit;
    this.craterDirty = true;
    this.craterChanged(before);
  }

  crater(position: THREE.Vector3, normal: THREE.Vector3, tier: CraterTier, set: CraterSet, size: number, glow = 0, scorchOnly = false): boolean {
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    const p = this.craters;
    const before = p.high;
    const t = CRATER_TIERS.indexOf(tier);
    const slot = p.place(this.now, position.x, position.y, position.z, nx, ny, nz, size, t);
    if (slot < 0) return false;
    const i = this.craterRing.base + slot;
    this.written[i] = ++this.sequence;
    const d = i * 4;
    const g = Math.min(Math.max(glow, 0), 1) * 0.9;
    // A repeat blast can dig into an old scorch, but a burn cannot fill a hole.
    const depth = Math.max(scorchOnly ? 0 : CRATER_DEPTH[set], p.refreshed ? this.data[d + 2]! % 1 : 0);
    if (p.refreshed && !p.upgraded) {
      // The same mark, hit again: fresh (its embers glow again if this blast's would), the same picture.
      this.data[d] = Math.floor(this.data[d]!) + Math.max(g, this.data[d]! % 1);
      this.data[d + 1] = this.now;
    } else {
      const cells = CRATER_CELLS[set][CRATER_TIERS[p.tier[slot]!]!];
      const cell = cells[Math.floor(Math.random() * cells.length)]!;
      const w = p.size[slot]!;
      // A refreshed mark that grew stays where it was; a new one lies where this blast struck.
      const rotation = Math.random() * Math.PI * 2;
      let tx: number, ty: number, tz: number;
      if (Math.abs(ny) < 0.9) {
        const l = 1 / Math.hypot(nz, nx);
        tx = nz * l;
        ty = 0;
        tz = -nx * l;
      } else {
        const l = 1 / Math.hypot(ny, nz);
        tx = 0;
        ty = -nz * l;
        tz = ny * l;
      }
      const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
      const c = Math.cos(rotation), s = Math.sin(rotation);
      const m = this.matrices;
      const o = i * 16;
      m[o] = (tx * c + bx * s) * w;
      m[o + 1] = (ty * c + by * s) * w;
      m[o + 2] = (tz * c + bz * s) * w;
      m[o + 3] = 0;
      m[o + 4] = (-tx * s + bx * c) * w;
      m[o + 5] = (-ty * s + by * c) * w;
      m[o + 6] = (-tz * s + bz * c) * w;
      m[o + 7] = 0;
      m[o + 8] = nx;
      m[o + 9] = ny;
      m[o + 10] = nz;
      m[o + 11] = 0;
      m[o + 12] = p.x[slot]! + nx * 0.002;
      m[o + 13] = p.y[slot]! + ny * 0.002;
      m[o + 14] = p.z[slot]! + nz * 0.002;
      m[o + 15] = 1;
      this.data[d] = cell + (p.refreshed ? Math.max(g, this.data[d]! % 1) : g);
      this.data[d + 1] = this.now;
      this.data[d + 2] = Flag.Crater + Math.floor(Math.random() * 4) * 8;
      this.onSpawn?.(set === 'metal' ? 'bulletMetal' : set === 'dirt' ? 'dirt' : 'crack', position);
    }
    this.data[d + 2] = Math.floor(this.data[d + 2]!) + depth;
    this.craterDirty = true;
    this.craterChanged(before);
    return true;
  }

  /** The crater ring is sent whole after any change: 128 slots at most, and only on a frame a blast or a fade changed it. */
  private craterChanged(before: number): void {
    const r = this.craterRing;
    r.live = this.craters.high;
    r.flush = Math.max(r.flush, before, r.live);
    const end = r.base + r.live;
    if (end > this.mesh.count) this.mesh.count = end;
  }

  splat(position: THREE.Vector3, normal: THREE.Vector3, size: number, velocity: THREE.Vector3,
    how: SplatHow = 'drop', wideOverride?: number, random?: () => number): void {
    const next = random ?? Math.random;
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const into = -(velocity.x * nx + velocity.y * ny + velocity.z * nz);
    let tx = velocity.x + nx * into, ty = velocity.y + ny * into, tz = velocity.z + nz * into;
    const skim = Math.hypot(tx, ty, tz);
    if (how === 'drop' || how === 'arc') this.feedRun(position, normal, ny, wideOverride ?? size, random);
    const pick = chooseSplat(size, skim < 0.01 ? 0 : speed, into, next(), how);
    const long = pick.long;
    const wide = wideOverride !== undefined ? wideOverride : pick.wide;
    const cell = pick.cell;
    this.onSpawn?.(how === 'mist' ? 'mist' : how === 'arc' ? 'splash' : 'blood', position, wide, !!random);
    if (speed < 0.01 || skim < 0.01) {
      this.lay(this.ringOf.blood, cell, Flag.Blood, position, normal, long, wide, next() * Math.PI * 2, next);
      return;
    }
    tx /= skim;
    ty /= skim;
    tz /= skim;
    const off = pick.lead * long;
    _at.set(position.x + tx * off, position.y + ty * off, position.z + tz * off);
    this.write(
      this.ringOf.blood, cell, Flag.Blood, _at, nx, ny, nz,
      tx * long, ty * long, tz * long,
      (ny * tz - nz * ty) * wide, (nz * tx - nx * tz) * wide, (nx * ty - ny * tx) * wide,
      lipOf(cell, Math.min(long, wide)), next,
    );
  }

  big(kind: BigKind, position: THREE.Vector3, normal: THREE.Vector3, size: number, dir?: THREE.Vector3, minor = false, random?: () => number): void {
    const next = random ?? Math.random;
    const r = this.ring(minor ? 'blood' : 'big');
    const [first, variants] = BIG_CELLS[kind];
    this.onSpawn?.(kind === 'drag' ? 'bloodSmear' : kind === 'soak' ? 'bloodPool' : 'splash', position, undefined, !!random);
    const cell = first + Math.floor(next() * variants);
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    const long = size;
    const wide = kind === 'drag' ? size / DRAG_ASPECT : size;
    let tx = 0, ty = 0, tz = 0;
    const wall = Math.abs(ny) < 0.6;
    if (kind === 'sheet' && wall) {
      // Across the wall, so the cell's own up is the world's and its runs hang down.
      const l = 1 / Math.hypot(nz, nx);
      tx = nz * l;
      tz = -nx * l;
    } else if (dir) {
      const into = dir.x * nx + dir.y * ny + dir.z * nz;
      tx = dir.x - nx * into;
      ty = dir.y - ny * into;
      tz = dir.z - nz * into;
    }
    const tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-3) {
      this.lay(r, cell, Flag.Blood, position, normal, long, wide, next() * Math.PI * 2, next);
      return;
    }
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // A fan and a drag are drawn from their left edge: the caller's point is where they start.
    const off = BIG_ROOT[kind] * long;
    _at.set(position.x + tx * off, position.y + ty * off, position.z + tz * off);
    this.write(
      r, cell, Flag.Blood, _at, nx, ny, nz,
      tx * long, ty * long, tz * long,
      (ny * tz - nz * ty) * wide, (nz * tx - nx * tz) * wide, (nx * ty - ny * tx) * wide,
      lipOf(cell, wide), next,
    );
  }

  print(position: THREE.Vector3, normal: THREE.Vector3, size: number, dir: THREE.Vector3, left: boolean, fade: number, seed?: number): void {
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    const into = dir.x * nx + dir.y * ny + dir.z * nz;
    let tx = dir.x - nx * into, ty = dir.y - ny * into, tz = dir.z - nz * into;
    const tl = Math.hypot(tx, ty, tz);
    if (tl < 1e-3) return;
    tx /= tl;
    ty /= tl;
    tz /= tl;
    // Now and then the foot slid as it came down. The sole is a third as wide as it is long; the cell is square.
    const cell = CELL.print + ((seed ?? Math.random()) < 0.2 ? 1 : 0);
    if (seed === undefined) this.onSpawn?.('print', position);
    this.write(
      this.ringOf.blood, cell, Flag.Blood, position, nx, ny, nz,
      tx * size, ty * size, tz * size,
      (ny * tz - nz * ty) * size, (nz * tx - nx * tz) * size, (nx * ty - ny * tx) * size,
      lipOf(cell, size), undefined, printThin(fade), left ? 2 : 0, seed,
    );
  }

  wipe(position: THREE.Vector3, normal: THREE.Vector3, size: number, rotation: number, thin: number, random?: () => number): void {
    const next = random ?? Math.random;
    const [first, variants] = KIND_CELLS.bloodSmear;
    this.onSpawn?.('bloodSmear', position, undefined, !!random);
    this.lay(this.ringOf.blood, first + Math.floor(next() * variants), Flag.Blood, position, normal, size, size, rotation, next, thin);
  }

  /** A palm pad and separate fingers at rest. After it slips, leave
   * narrow broken lanes between those two actual points of pressure.
   * Keep moving marks out of the persistent floor tiles. */
  contact(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, travel: number, ink: number, side: number, support: ContactSupport | null): void {
    const ring = support ? this.ringOf.bulletMetal : this.bloodRing;
    const seed = Math.abs(p.x * 3.17 + p.y * 7.37 + p.z * 5.79) % 1;
    const width = 0.62 + 0.38 * ink;
    _across.crossVectors(n, along);
    const stamp = (cell: number, x: number, y: number, len: number, wide: number, tilt = 0, loss = 0) => {
      _stamp.copy(p).addScaledVector(along, x).addScaledVector(_across, y * side);
      _stampAxis.copy(along).addScaledVector(_across, tilt * side).normalize();
      _stampSide.crossVectors(n, _stampAxis);
      wide *= width;
      const slot = ring.base + ring.cursor;
      this.write(ring, cell, Flag.Blood, _stamp, n.x, n.y, n.z,
        _stampAxis.x * len, _stampAxis.y * len, _stampAxis.z * len,
        _stampSide.x * wide, _stampSide.y * wide, _stampSide.z * wide,
        lipOf(cell, Math.min(len, wide)), undefined, 0.26 + 0.48 * (1 - ink) + loss, side < 0 ? 2 : 0, seed);
      if (support) {
        const local = new THREE.Matrix4().fromArray(this.matrices, slot * 16).premultiply(support.inverse);
        this.attached.set(slot, { object: support, version: support.display ? -1 : support.revision, local });
      }
    };
    if (!side || travel > 0) {
      stamp(CELL.wipe + (side ? 2 : 0), 0, 0, 0.14 + 1.48 * travel, side ? 0.365 : 0.55);
      return;
    }
    stamp(CELL.drop + 3, -0.017, 0, 0.19, 0.2);
    stamp(CELL.drop, 0.022, 0.061, 0.115, 0.041, 0.72, 0.04);
    stamp(CELL.drop, 0.067, 0.039, 0.125, 0.036, 0.17, 0.04);
    stamp(CELL.drop, 0.076, 0.011, 0.137, 0.037, 0.04, 0.06);
    if (ink > 0.17) stamp(CELL.drop, 0.068, -0.016, 0.118, 0.034, -0.1, 0.09);
    if (ink > 0.3) stamp(CELL.drop, 0.052, -0.044, 0.089, 0.029, -0.23, 0.12);
  }

  /** A quiet spot from a moving wound or glove. No impact voice or new wet source. */
  bead(point: THREE.Vector3, normal: THREE.Vector3, size: number, seed: number): void {
    this.lay(this.ringOf.blood, CELL.drop + (seed > 0.66 ? 1 : 0), Flag.Blood,
      point, normal, size, size, seed * Math.PI * 2, undefined, 0.43, 0, seed);
  }

  /** No randomized reach, second growth animation or impact sound.
   * A negative run aspect draws the entire traversed segment. */
  runoff(point: THREE.Vector3, normal: THREE.Vector3, length: number, width: number, seed: number, along?: THREE.Vector3): void {
    if (along) {
      _stamp.copy(point).addScaledVector(along, length * 0.5);
      _across.crossVectors(normal, along).multiplyScalar(width);
      this.write(this.bloodRing, 0, Flag.Run, _stamp, normal.x, normal.y, normal.z,
        along.x * length, along.y * length, along.z * length, _across.x, _across.y, _across.z,
        -length / width, undefined, 0.5, 0, seed);
      return;
    }
    _stamp.copy(point);
    _stamp.y -= length * 0.5;
    this.write(this.bloodRing, CELL.wipe, Flag.Blood, _stamp, normal.x, 0, normal.z,
      0, -length, 0, normal.z * width, 0, -normal.x * width,
      lipOf(CELL.wipe, width), undefined, 0.23, 0, seed);
  }

  /** A loose plate skims the ground. Keep the edge aligned with its slide. */
  plateScrape(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, length: number): void {
    const seed = Math.abs(p.x * 5.59 + p.z * 1.73) % 1;
    const cell = CELL.slash + (seed > 0.5 ? 1 : 0);
    _stamp.copy(p).addScaledVector(along, length * 0.36);
    _across.crossVectors(n, along).multiplyScalar(length * 0.48);
    this.write(this.ringOf.slash, cell, Flag.Mark, _stamp, n.x, n.y, n.z,
      along.x * length, along.y * length, along.z * length,
      _across.x, _across.y, _across.z, lipOf(cell, length * 0.48), undefined, 0.38, 0, seed);
  }

  /** A finite wet press or scrape. A moving contact belongs in the existing
   * attachment ring so lifting it cannot leave a second copy on the floor. */
  rub(p: THREE.Vector3, n: THREE.Vector3, along: THREE.Vector3, length: number, width: number, ink: number,
    support: ContactSupport | THREE.Object3D | null, broken: boolean): void {
    const ring = support ? this.ringOf.bulletMetal : this.bloodRing;
    const slot = ring.base + ring.cursor;
    const seed = Math.abs(p.x * 6.71 + p.y * 2.71 + p.z * 4.91) % 1;
    const cell = broken ? CELL.wipe + (seed > 0.68 ? 2 : 0) : CELL.drop + (seed > 0.5 ? 3 : 1);
    _across.crossVectors(n, along).multiplyScalar(width * (broken ? 2.8 : 1.82));
    const len = length * (broken ? 1.54 : 1.94);
    this.write(ring, cell, Flag.Blood, p, n.x, n.y, n.z, along.x * len, along.y * len, along.z * len,
      _across.x, _across.y, _across.z, lipOf(cell, width), undefined, 0.2 + 0.53 * (1 - ink), seed > 0.5 ? 2 : 0, seed);
    if (!support) return;
    const local = new THREE.Matrix4().fromArray(this.matrices, slot * 16);
    if ('live' in support) {
      local.premultiply(support.inverse);
      this.attached.set(slot, { object: support, version: support.display ? -1 : support.revision, local });
    } else {
      const version = anchorVersion.get(support) ?? 0;
      anchorVersion.set(support, version);
      this.attached.set(slot, { object: support, version, local });
      _attachedMatrix.multiplyMatrices(support.matrixWorld, local).toArray(this.matrices, slot * 16);
    }
  }

  /** A wheel picks up narrow, broken parallel streaks. Project the actual
   * travel onto the support plane so reversing and skids follow the ground. */
  tireMark(point: THREE.Vector3, n: THREE.Vector3, dx: number, dz: number, width: number, fade: number): void {
    const dot = dx * n.x + dz * n.z;
    const x = dx - n.x * dot, y = -n.y * dot, z = dz - n.z * dot;
    const len = Math.hypot(x, y, z);
    if (len < 0.05) return;
    const scale = width * 2.6 / len;
    const cell = CELL.wipe + 2;
    const seed = Math.abs(point.x * 5.59 + point.z * 1.73) % 1;
    // The same rolling sound spans the trail. Don't fire another wet
    // impact voice for every segment of a single tire.
    this.write(this.ringOf.blood, cell, Flag.Blood, point, n.x, n.y, n.z,
      x * 1.54, y * 1.54, z * 1.54,
      (n.y * z - n.z * y) * scale, (n.z * x - n.x * z) * scale, (n.x * y - n.y * x) * scale,
      lipOf(cell, width), undefined, 0.2 + 0.76 * fade, seed > 0.5 ? 2 : 0, seed);
  }

  /** A big enough stain on a wall runs. Bigger stains feed more runs. */
  private feedRun(position: THREE.Vector3, normal: THREE.Vector3, ny: number, size: number, random?: () => number): void {
    if (Math.abs(ny) > RUN_WALL || size < RUN_FROM) return;
    const next = random ?? Math.random;
    const odds = (size - RUN_FROM) / (RUN_SURE - RUN_FROM);
    let runs = Math.floor(odds) + (next() < odds % 1 ? 1 : 0);
    runs = Math.min(runs, 3);
    for (let i = 0; i < runs; i++) {
      _at.copy(position);
      if (i > 0) _at.y += (next() - 0.5) * size * 0.3;
      this.run(_at, normal, size * (i === 0 ? 1 : 0.6), random);
    }
  }

  run(position: THREE.Vector3, normal: THREE.Vector3, size: number, random?: () => number): void {
    const next = random ?? Math.random;
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    if (Math.abs(ny) > RUN_WALL) return;
    this.onSpawn?.('run', position, undefined, !!random);
    // Down the wall: gravity with the part into the wall taken out.
    let dx = ny * nx, dy = -1 + ny * ny, dz = ny * nz;
    const dl = Math.hypot(dx, dy, dz);
    dx /= dl;
    dy /= dl;
    dz /= dl;
    const long = Math.min(Math.max(size * (2 + next() * 3.5), 0.18), 1.4);
    const wide = Math.min(Math.max(size * (0.08 + next() * 0.1), 0.014), 0.08);
    // Off to one side of the stain and starting inside it, so it reads as running out of it.
    const side = (next() - 0.5) * size * 0.45;
    // Across it: the normal crossed with down, so the quad faces out of the wall.
    const sx = ny * dz - nz * dy, sy = nz * dx - nx * dz, sz = nx * dy - ny * dx;
    const start = long * 0.5 - size * 0.12;
    _at.set(
      position.x + dx * start + sx * side,
      position.y + dy * start + sy * side,
      position.z + dz * start + sz * side,
    );
    this.write(
      this.ringOf.blood, 0, Flag.Run, _at, nx, ny, nz,
      dx * long, dy * long, dz * long,
      sx * wide, sy * wide, sz * wide,
      long / wide, next, 0.5, 0,
    );
  }

  /**
   * Places one cohesive pour-off or death pool (`CELL.pool`, `Flag.Blood`) of visible `diameter` metres and returns an
   * opaque handle for `updatePool`. Written directly into the blood ring without entering soak-cell replacement slots so
   * other drops in the same 0.5 m cell never overwrite an active growing pool.
   */
  placePool(
    position: THREE.Vector3,
    normal: THREE.Vector3,
    diameter: number,
    rotation = 0,
    aspect = 1,
    style: 'pour' | 'death' = 'pour',
    quietSeed?: number,
    random?: () => number,
  ): number {
    const next = random ?? Math.random;
    const r = this.bloodRing;
    const inv = 1 / Math.hypot(normal.x, normal.y, normal.z);
    const nx = normal.x * inv, ny = normal.y * inv, nz = normal.z * inv;
    let tx: number, ty: number, tz: number;
    if (Math.abs(ny) < 0.9) {
      const l = 1 / Math.hypot(nz, nx);
      tx = nz * l;
      ty = 0;
      tz = -nx * l;
    } else {
      const l = 1 / Math.hypot(ny, nz);
      tx = 0;
      ty = -nz * l;
      tz = ny * l;
    }
    const bx = ny * tz - nz * ty, by = nz * tx - nx * tz, bz = nx * ty - ny * tx;
    const c = Math.cos(rotation), s = Math.sin(rotation);
    // Pour pool average edgeR = 0.70; multi-lobed death pool average edgeR = 0.64.
    const isDeath = style === 'death';
    const scaleDiv = isDeath ? 0.62 : 0.70;
    const longSize = Math.max(diameter, 0.01) / scaleDiv;
    const wideSize = longSize / Math.max(1, aspect);
    const cell = CELL.pool + Math.floor((quietSeed ?? next()) * 3);
    const at = r.cursor;
    const i = r.base + at;
    if (r.live === r.limit) {
      r.retired++;
      this.floor.retire(i);
      if (this.onRetire) this.onRetire(r.name, this.matrices, this.data, i);
    } else {
      r.live++;
      const end = r.base + r.live;
      if (end > this.mesh.count) this.mesh.count = end;
    }
    this.unsoak(at);
    const m = this.matrices;
    const o = i * 16;
    m[o] = (tx * c + bx * s) * longSize;
    m[o + 1] = (ty * c + by * s) * longSize;
    m[o + 2] = (tz * c + bz * s) * longSize;
    m[o + 3] = 0;
    m[o + 4] = (-tx * s + bx * c) * wideSize;
    m[o + 5] = (-ty * s + by * c) * wideSize;
    m[o + 6] = (-tz * s + bz * c) * wideSize;
    m[o + 7] = 0;
    m[o + 8] = nx;
    m[o + 9] = ny;
    m[o + 10] = nz;
    m[o + 11] = 0;
    m[o + 12] = position.x + nx * 0.002;
    m[o + 13] = position.y + ny * 0.002;
    m[o + 14] = position.z + nz * 0.002;
    m[o + 15] = 1;
    this.written[i] = ++this.sequence;
    const flips = flipsOf(cell) & Math.floor((quietSeed === undefined ? next() : quietSeed * 13 % 1) * 4);
    const d = i * 4;
    // Fractional `vOpDecal.x` encodes pool mode: 0.15 pour (no initial ripple), 0.50 pour (active ripple), 0.85 death (no ripple).
    this.data[d] = cell + (isDeath ? 0.85 : 0.15);
    this.data[d + 1] = this.now;
    this.data[d + 2] = Flag.Blood + flips * 8 + (quietSeed ?? next()) * 0.99;
    this.data[d + 3] = lipOf(cell, wideSize);
    if (r.dirtyStart < 0) r.dirtyStart = r.cursor;
    r.dirtyCount = Math.min(r.dirtyCount + 1, r.limit);
    r.cursor = (r.cursor + 1) % r.limit;
    const gen = this.poolGenSeq = (this.poolGenSeq % 0x1ffff) + 1;
    this.poolGen[at] = gen;
    const handle = (gen << 14) | at;
    if (this.poolFlow && quietSeed === undefined) {
      this.recentPools[this.poolCursor] = handle;
      this.poolCursor = (this.poolCursor + 1) % this.recentPools.length;
      this.connectPool(i, diameter, this.now);
    }
    if (quietSeed === undefined) this.onSpawn?.('bloodPool', position, undefined, !!random);
    return handle;
  }

  /** A collected sheet can change its centre, aspect and support. Keep its
   * original outline seed and clock, and never link it to an unrelated
   * world-space neighbour through the neck cache of ordinary pour pools. */
  shapePool(handle: number, p?: THREE.Vector3, n?: THREE.Vector3, axis?: THREE.Vector3,
    length = 0, width = 0, strike = false, pull = 0, field?: PoolField, transient = false): boolean {
    const at = handle & 0x3fff, gen = handle >>> 14, r = this.bloodRing;
    if (!gen || at >= r.live || this.poolGen[at] !== gen) return false;
    if (!p) return true;
    const i = r.base + at, m = this.matrices, o = i * 16;
    if (!n || !axis || length <= 0 || width <= 0) {
      this.poolGen[at] = 0;
      m.fill(0, o, o + 16);
      this.markLooseMat(i, r);
      return true;
    }
    if (transient) this.floor.skipBake(i);
    _stampAxis.copy(axis).multiplyScalar(length / 0.70).toArray(m, o);
    _stampSide.crossVectors(n, axis).multiplyScalar(width / 0.70).toArray(m, o + 4);
    n.toArray(m, o + 8);
    _stamp.copy(p).addScaledVector(n, 0.002).toArray(m, o + 12);
    const d = i * 4, cell = Math.floor(this.data[d]!);
    if (this.poolFlow && pull > 0) {
      // Pack a liquid tongue along the major axis. Match the existing
      // pool shader's 7 direction bits and 5 reach bits in mirrored UVs.
      const mirror = Math.floor(this.data[d + 2]! / 8) & 1;
      m[o + 11] = Math.round(Math.min(1, pull) * 31) * 128 + mirror * 64;
    } else m[o + 11] = 0;
    if (strike) {
      this.data[d] = cell + 0.50;
      this.data[d + 1] = this.now;
    }
    this.data[d + 3] = lipOf(cell, width / 0.70);
    if (field && this.beds) {
      // Only live tracked reservoirs bind tiles. Restore a conventional
      // stain before returning a tile, so a later owner cannot animate it.
      this.data[d + 2] = this.data[d + 2]! % 8;
      this.data[d + 3] = -1 - field.slot;
      // A negative tile offset is never interpreted as a neck when
      // this mark eventually collapses into the coarse dry floor map.
      m[o + 11] = -(field.x0 + 64 * field.z1);
      if (field.dirty) {
        this.beds.image.data!.set(field.pixels, field.slot * field.pixels.length);
        field.dirty = false;
        this.beds.needsUpdate = true;
      }
    }
    if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = i;
    else r.flush = Math.max(r.flush, r.live);
    return true;
  }

  /** Keep the exact wet perimeter for a small ring of set stains.
   * Reclaim only a still-owned slot, returning that older stain to its
   * procedural silhouette before copying the new one. */
  settlePool(handle: number): void {
    if (!this.beds || !this.shapePool(handle)) return;
    const r = this.bloodRing, slot = r.base + (handle & 0x3fff);
    const d = slot * 4 + 3, from = -1 - this.data[d]!;
    if (from < 0 || from >= BED_COUNT) return;
    const to = BED_COUNT + this.archiveAt;
    const old = this.oldBeds[this.archiveAt]!;
    if (this.shapePool(old)) {
      const i = r.base + (old & 0x3fff), o = i * 16;
      const m = this.matrices;
      m[o + 11] = 0;
      this.data[i * 4 + 3] = lipOf(CELL.pool, Math.hypot(m[o + 4]!, m[o + 5]!, m[o + 6]!));
      if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = i;
      else r.flush = Math.max(r.flush, r.live);
    }
    const stride = BED_SIZE * BED_SIZE * 2;
    this.beds.image.data!.copyWithin(to * stride, from * stride, (from + 1) * stride);
    this.beds.needsUpdate = true;
    this.data[d] = -1 - to;
    this.oldBeds[this.archiveAt] = handle;
    this.archiveAt = (this.archiveAt + 1) % BED_ARCHIVE;
    if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = slot;
    else r.flush = Math.max(r.flush, r.live);
  }

  /**
   * Resizes an existing pool in-place to `diameter` metres and refreshes its wetness timestamp `wetTime`.
   * Preserves the pool's aspect ratio and style; sets the active ripple flag only on pour pools when `ripple` is true.
   * Uploads only that single slot via `loose`; returns false if the slot was cleared or retired.
   */
  updatePool(handle: number, diameter: number, wetTime: number, ripple = false): boolean {
    if (handle < 0) return false;
    const at = handle & 0x3fff;
    const gen = handle >>> 14;
    const r = this.bloodRing;
    if (!gen || at >= r.live || this.poolGen[at] !== gen) return false;
    const i = r.base + at;
    const m = this.matrices;
    const o = i * 16;
    const curA = Math.hypot(m[o]!, m[o + 1]!, m[o + 2]!);
    const curB = Math.hypot(m[o + 4]!, m[o + 5]!, m[o + 6]!);
    if (curA < 1e-5 || curB < 1e-5) return false;
    const d = i * 4;
    const prev = this.data[d]!;
    const cell = Math.floor(prev);
    const isDeath = (prev - cell) > 0.68;
    const scaleDiv = isDeath ? 0.62 : 0.70;
    const longSize = Math.max(diameter, 0.01) / scaleDiv;
    const scale = longSize / curA;
    m[o] = m[o]! * scale;
    m[o + 1] = m[o + 1]! * scale;
    m[o + 2] = m[o + 2]! * scale;
    m[o + 4] = m[o + 4]! * scale;
    m[o + 5] = m[o + 5]! * scale;
    m[o + 6] = m[o + 6]! * scale;
    this.data[d] = cell + (isDeath ? 0.85 : ripple ? 0.50 : 0.15);
    this.data[d + 1] = wetTime;
    this.data[d + 3] = lipOf(cell, curB * scale);
    if (this.poolFlow) this.connectPool(i, diameter, wetTime);
    if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = i;
    else r.flush = Math.max(r.flush, r.live);
    return true;
  }

  private connectPool(slot: number, diameter: number, now: number): void {
    if (diameter < 0.1) return;
    const r = this.bloodRing;
    for (const handle of this.recentPools) {
      const at = handle & 0x3fff;
      const other = r.base + at;
      if (at >= r.live || slot === other || this.poolGen[at] !== (handle >>> 14)) continue;
      if (now - this.data[other * 4 + 1]! >= POOL_WET_SECONDS) continue;
      if (!joinPools(this.matrices, this.data, slot, other)) continue;
      if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = other;
      else r.flush = Math.max(r.flush, r.live);
    }
  }

  disturbPool(x: number, y: number, z: number, fx: number, fz: number, sliding: boolean): void {
    if (!this.poolFlow) return;
    // Positive time for a foot, negative for a heavier sliding contact, zero for unused.
    this.wakeUntil.value = this.now + WAKE_SECONDS;
    this.wakes[this.wakeCursor]!.set(x, y, z, (this.now + 1) * (sliding ? -1 : 1));
    this.wakeDirs[this.wakeCursor]!.set(fx, fx === 0 && fz === 0 ? 1 : fz);
    this.wakeCursor = (this.wakeCursor + 1) % this.wakes.length;
  }

  /**
   * Writes one instance. `a` and `b` are the quad's edges, already scaled. `w` is the wet lip's width for blood
   * (`lipOf`) or a run's length over its width. `thin`: 0.5 is the outline as drawn, less is fuller, more is thinner.
   * `flips`: 1 mirrors the cell in X, 2 in Y; -1 picks from what the cell allows.
   */
  private write(
    r: RingState, cell: number, flag: Flag, position: THREE.Vector3, nx: number, ny: number, nz: number,
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, w: number,
    random = Math.random, thin = 0.42 + random() * 0.16, flips = -1, seed?: number,
  ): void {
    let at = r.cursor;
    let spot: SoakCell | undefined;
    let key = 0;
    let layers = 0;
    if (r === this.bloodRing) {
      key = this.cellKey(position);
      spot = this.cells.get(key);
      layers = (Math.hypot(ax, ay, az) * Math.hypot(bx, by, bz) * SOAK_INK) / (SOAK_CELL * SOAK_CELL);
      // A soaked spot: a small stain (half a metre across or less) takes the place of the oldest this cell remembers, if
      // that slot is still its own. A pool, a run, a smear or a splash always lands: they are few, and they are the cover.
      if (spot && this.soak > 0 && flag === Flag.Blood && layers <= SOAK_SMALL && spot.layers >= this.soak && spot.n > 0) {
        const old = spot.slots[spot.at]!;
        if (old < r.live && this.slotCell[old] === key) {
          at = old;
          this.soaked++;
        }
      }
      this.poolGen[at] = 0;
    }
    const i = r.base + at;
    if (r.name === 'mark') this.attached.delete(i);
    else if (r === this.armourRing) this.unanchor(i);
    const reuse = at !== r.cursor;
    if (reuse) {
      // Its place in the ring is an older one's: it goes when that one would have. What it replaces goes into a floor
      // tile first, if it can, so a soaked spot keeps every layer it ever had.
      this.floor.retire(i);
    } else if (r.live === r.limit) {
      r.retired++;
      this.floor.retire(i);
      if (this.onRetire) this.onRetire(r.name, this.matrices, this.data, i);
    } else {
      r.live++;
      const end = r.base + r.live;
      if (end > this.mesh.count) this.mesh.count = end;
    }
    if (key !== 0) {
      this.unsoak(at);
      // The count may have emptied and dropped the cell.
      spot = this.cells.get(key);
      if (!spot) this.cells.set(key, (spot = { layers: 0, slots: new Int32Array(SOAK_MEMORY), at: 0, n: 0 }));
      spot.layers += layers;
      this.slotCell[at] = key;
      this.slotLayers[at] = layers;
      if (reuse) spot.at = (spot.at + 1) % spot.n;
      else if (spot.n < SOAK_MEMORY) spot.slots[spot.n++] = at;
      else {
        spot.slots[spot.at] = at;
        spot.at = (spot.at + 1) % SOAK_MEMORY;
      }
    }
    const m = this.matrices;
    const o = i * 16;
    m[o] = ax;
    m[o + 1] = ay;
    m[o + 2] = az;
    m[o + 3] = 0;
    m[o + 4] = bx;
    m[o + 5] = by;
    m[o + 6] = bz;
    m[o + 7] = 0;
    m[o + 8] = nx;
    m[o + 9] = ny;
    m[o + 10] = nz;
    m[o + 11] = 0;
    m[o + 12] = position.x + nx * 0.002;
    m[o + 13] = position.y + ny * 0.002;
    m[o + 14] = position.z + nz * 0.002;
    m[o + 15] = 1;
    this.written[i] = ++this.sequence;
    if (flips < 0) flips = flipsOf(cell) & Math.floor(random() * 4);
    const d = i * 4;
    this.data[d] = cell + Math.min(Math.max(thin, 0), 1) * 0.9;
    this.data[d + 1] = this.now;
    // Whole part: what it is and how it is mirrored. Fraction: this decal's own seed for the shader.
    this.data[d + 2] = flag + flips * 8 + (seed ?? random()) * 0.99;
    this.data[d + 3] = w;
    // Fresh blood landing on dried stains in the same cell re-wets them so they catch light again.
    if (spot && (flag === Flag.Blood || flag === Flag.Grow)) {
      const px = position.x, pz = position.z;
      for (let s = 0; s < spot.n; s++) {
        const old = spot.slots[s]!;
        if (old === at || old >= r.live || this.slotCell[old] !== key) continue;
        const oi = r.base + old;
        const od = oi * 4;
        if (this.now - this.data[od + 1]! <= 15) continue;
        const om = oi * 16;
        const dx = m[om + 12]! - px, dz = m[om + 14]! - pz;
        if (dx * dx + dz * dz > 0.25) continue;
        this.data[od + 1] = this.now;
        if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = oi;
        else r.flush = Math.max(r.flush, r.live);
      }
    }

    if (reuse) {
      // Out of the run of slots the cursor is writing: sent on its own, or with the whole ring if there are too many.
      if (this.looseCount < this.loose.length) this.loose[this.looseCount++] = i;
      else r.flush = Math.max(r.flush, r.live);
      return;
    }
    if (r.dirtyStart < 0) r.dirtyStart = r.cursor;
    r.dirtyCount = Math.min(r.dirtyCount + 1, r.limit);
    r.cursor = (r.cursor + 1) % r.limit;
  }

  /** Fade times of marks that started fading go to the buffer; marks whose fade has finished are emptied. */
  private updateCraters(): void {
    const p = this.craters;
    if (p.high === 0) return;
    const base = this.craterRing.base;
    if (this.craterDirty) {
      this.craterDirty = false;
      for (let i = 0; i < p.high; i++) this.data[(base + i) * 4 + 3] = p.dieAt[i]!;
    }
    const before = p.high;
    const n = p.sweep(this.now, this.swept);
    if (n === 0) return;
    for (let k = 0; k < n; k++) this.matrices.fill(0, (base + this.swept[k]!) * 16, (base + this.swept[k]! + 1) * 16);
    this.craterChanged(before);
  }

  /** Every decal fades away over `seconds` and the buffer is then cleared: the floor at a wave break, with nothing popping. */
  fadeOut(seconds: number): void {
    if (this.total === 0) return;
    this.fading = Math.max(seconds, 0.01);
    this.fadeFrom = this.now;
  }

  clear(): void {
    this.held.length = 0;
    this.fading = 0;
    this.fade.value = 1;
    this.floor.clear();
    this.scorchFloor.clear();
    for (const r of this.rings) {
      if (r.live > 0) {
        this.matrices.fill(0, r.base * 16, (r.base + r.live) * 16);
        r.flush = Math.max(r.flush, r.live);
      }
      r.flushMat = 0;
      r.dirtyStart = -1;
      r.dirtyCount = 0;
      r.cursor = 0;
      r.live = 0;
      r.retired = 0;
    }
    this.craters.clear();
    this.cells.clear();
    this.attached.clear();
    this.anchors.clear();
    this.armourOf.fill(null);
    this.slotCell.fill(0);
    this.poolGen.fill(0);
    this.oldBeds.fill(0);
    this.archiveAt = 0;
    this.recentPools.fill(-1);
    this.wakeUntil.value = 0;
    for (const wake of this.wakes) wake.w = 0;
    this.soaked = 0;
    this.looseCount = 0;
    this.looseMatCount = 0;
    // The zeroed slots still have to reach the GPU, so the draw keeps its length until `update` has sent them.
  }

  /** Insertion-sorts a small list of slot indices and adds coalesced upload ranges. */
  private pushCoalescedRanges(slots: Int32Array, count: number, includeExtra: boolean): void {
    for (let k = 1; k < count; k++) {
      const v = slots[k]!;
      let j = k - 1;
      while (j >= 0 && slots[j]! > v) {
        slots[j + 1] = slots[j]!;
        j--;
      }
      slots[j + 1] = v;
    }
    let start = slots[0]!;
    let end = start;
    for (let k = 1; k < count; k++) {
      const s = slots[k]!;
      if (s <= end + 1) {
        if (s > end) end = s;
      } else {
        const len = end - start + 1;
        this.mesh.instanceMatrix.addUpdateRange(start * 16, len * 16);
        if (includeExtra) this.extra.addUpdateRange(start * 4, len * 4);
        start = s;
        end = s;
      }
    }
    const len = end - start + 1;
    this.mesh.instanceMatrix.addUpdateRange(start * 16, len * 16);
    if (includeExtra) this.extra.addUpdateRange(start * 4, len * 4);
  }

  /** Uploads what changed and prepares the draw. */
  update(worldTime: number, depth: THREE.Texture, camera: THREE.PerspectiveCamera): void {
    this.now = worldTime;
    this.time.value = worldTime;
    if (this.fading > 0) {
      const left = 1 - (worldTime - this.fadeFrom) / this.fading;
      if (left <= 0) this.clear();
      else this.fade.value = left;
    }
    this.depth.value = depth;
    this.updateCraters();
    const e = camera.projectionMatrix.elements;
    this.proj.value.set(e[10]!, e[14]!);
    // Do not re-anchor held marks to the already resolved ragdoll.
    if (!this.held.length) {
      this.moveAttachedMarks();
      this.moveArmourMarks();
    }
    let anyMat = false;
    let anyExtra = false;
    if (this.looseCount > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.extra.clearUpdateRanges();
      anyMat = true;
      anyExtra = true;
      this.pushCoalescedRanges(this.loose, this.looseCount, true);
      this.looseCount = 0;
    }
    if (this.looseMatCount > 0) {
      if (!anyMat) {
        this.mesh.instanceMatrix.clearUpdateRanges();
        anyMat = true;
      }
      this.pushCoalescedRanges(this.looseMat, this.looseMatCount, false);
      this.looseMatCount = 0;
    }
    for (const r of this.rings) {
      if (r.dirtyCount === 0 && r.flush === 0 && r.flushMat === 0) continue;
      if (!anyMat) {
        this.mesh.instanceMatrix.clearUpdateRanges();
        anyMat = true;
      }
      if ((r.flush > 0 || r.dirtyCount > 0) && !anyExtra) {
        this.extra.clearUpdateRanges();
        anyExtra = true;
      }
      if (r.flush > 0) {
        const span = Math.max(r.flush, r.flushMat);
        this.mesh.instanceMatrix.addUpdateRange(r.base * 16, span * 16);
        this.extra.addUpdateRange(r.base * 4, r.flush * 4);
        r.flush = 0;
        r.flushMat = 0;
      } else if (r.flushMat > 0) {
        this.mesh.instanceMatrix.addUpdateRange(r.base * 16, r.flushMat * 16);
        r.flushMat = 0;
      }
      if (r.dirtyCount > 0) {
        // A ring's dirty stretch can wrap past its end: then it is two ranges.
        const start = r.dirtyStart;
        const count = r.dirtyCount;
        const first = Math.min(count, r.limit - start);
        this.mesh.instanceMatrix.addUpdateRange((r.base + start) * 16, first * 16);
        this.extra.addUpdateRange((r.base + start) * 4, first * 4);
        if (first < count) {
          this.mesh.instanceMatrix.addUpdateRange(r.base * 16, (count - first) * 16);
          this.extra.addUpdateRange(r.base * 4, (count - first) * 4);
        }
        r.dirtyStart = -1;
        r.dirtyCount = 0;
      }
    }
    if (!anyMat) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (anyExtra) this.extra.needsUpdate = true;
    this.recount();
  }
}
