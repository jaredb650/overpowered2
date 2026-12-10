/**
 * The map without the picture: for the PVP server (docs/proposals/pvp.md, section 8.2), which runs in Node and has no
 * screen. `HeadlessPhysics` is a Rapier world with the queries a server asks (ray, line of sight, floor height), and
 * `createHeadlessKit` is a `Kit` that makes every collider and draws nothing.
 *
 * The kit is the real `Kit` class with its geometry writer and voxel grid swapped for ones that do nothing. So a wall,
 * ramp, stair or truss runs the very code the browser runs: the same frame stack, the same numbers drawn from `rng`,
 * the same collider at the same place. Nothing here reads the DOM, a canvas or WebGL.
 *
 * What it does not build: the things `World` adds after the map authors have run (`src/world/objects.ts`): the walls,
 * gates and shacks of `spec.structures`, breakables, destruction clusters and barrels. They are in the spec for the
 * server to make its own.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CG, type PhysicsSystem, type RayHit, type SurfaceKind } from '../../core/contracts';
import { MapSpec } from '../map/spec';
import { Geo } from './geo';
import { Kit, type LampColor } from './kit';
import { resetSignAtlas } from './signs';
import { resetStencilAtlas } from './stencil';
import type { Voxels } from './voxels';

export interface Vec3Like { x: number; y: number; z: number }
export interface QuatLike { x: number; y: number; z: number; w: number }

/** What `castRay` found. `hit` is always true: a miss is `null`. */
export interface HeadlessRayHit {
  hit: boolean;
  /** Metres from the origin, whatever the length of the direction given. */
  dist: number;
  point: Vec3Like;
  normal: Vec3Like;
  colliderHandle: number;
}

/** Rapier group word: memberships in the high 16 bits, filter in the low 16 bits. As physics/Physics.ts. */
const groups = (membership: number, filter: number): number => (((membership & 0xffff) << 16) | (filter & 0xffff)) >>> 0;
/** Filter word for a query that should hit everything in `mask`. With CG.Air in it, the invisible containment is not met. */
const queryGroups = (mask: number): number => groups(mask & CG.Air ? CG.Air : 0xffff, mask);
const WORLD_GROUPS = groups(CG.World, 0xffff);
const FRICTION = 0.8;
/** The same gravity as the game's (physics/Physics.ts). */
export const HEADLESS_GRAVITY = -19;
/** A line of sight stops this far short of its end, so a point resting on a floor or wall is not hidden by it. */
const SIGHT_SLACK = 0.01;
/** Fastest a blast throws a body, and the speed a light piece takes per unit of strength. As physics/Physics.ts. */
const MAX_BLAST_SPEED = 16;
const DEBRIS_SPEED = 0.2;

let rapierReady: Promise<void> | null = null;
/** Loads Rapier's WASM once for the process. Every later call gets the same promise. */
export function initRapier(): Promise<void> {
  return (rapierReady ??= RAPIER.init().catch((err: unknown) => {
    rapierReady = null;
    throw err;
  }));
}

export class HeadlessPhysics implements PhysicsSystem {
  readonly R = RAPIER;
  readonly world: RAPIER.World;
  readonly preStep = new Set<(dt: number) => void>();
  readonly radialListeners = new Set<(center: THREE.Vector3, radius: number, strength: number) => void>();
  stepMs = 0;

  private readonly surfaces = new Map<number, SurfaceKind>();
  private readonly noClimb = new Set<number>();
  private readonly capsules = new Map<number, RAPIER.Capsule>();
  private readonly ray: RAPIER.Ray;
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  private readonly dir = { x: 0, y: 0, z: 0 };
  private readonly origin = { x: 0, y: 0, z: 0 };
  private anchor: RAPIER.RigidBody | null = null;
  private radialBall: RAPIER.Ball | null = null;
  /** Collider count the queries last saw. Rapier's queries read a tree that only a step brings up to date. */
  private seen = -1;
  private stale = true;
  private disposed = false;

  private constructor(gravity: number) {
    this.world = new RAPIER.World({ x: 0, y: gravity, z: 0 });
    this.world.numSolverIterations = 4;
    this.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
  }

  /** Must finish before any other physics call. */
  static async create(opts: { gravity?: number } = {}): Promise<HeadlessPhysics> {
    await initRapier();
    return new HeadlessPhysics(opts.gravity ?? HEADLESS_GRAVITY);
  }

  // ---- static geometry: what Kit and the map authors call -----------------------------------------------------

  /** A fixed box. Either the game's form (centre, half sizes, rotation, surface) or plain numbers. */
  addStaticBox(center: Vec3Like, halfExtents: Vec3Like, rotation: QuatLike | null, surface?: SurfaceKind): RAPIER.Collider;
  addStaticBox(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, rotation?: QuatLike | null, surface?: SurfaceKind): RAPIER.Collider;
  addStaticBox(
    a: Vec3Like | number, b: Vec3Like | number, c?: QuatLike | number | null, d?: SurfaceKind | number,
    hy?: number, hz?: number, rot?: QuatLike | null, surf?: SurfaceKind,
  ): RAPIER.Collider {
    let cx: number, cy: number, cz: number, hx: number, hyy: number, hzz: number;
    let rotation: QuatLike | null, surface: SurfaceKind;
    if (typeof a === 'number') {
      cx = a; cy = b as number; cz = c as number; hx = d as number; hyy = hy!; hzz = hz!;
      rotation = rot ?? null; surface = surf ?? 'concrete';
    } else {
      const h = b as Vec3Like;
      cx = a.x; cy = a.y; cz = a.z; hx = h.x; hyy = h.y; hzz = h.z;
      rotation = (c as QuatLike | null | undefined) ?? null; surface = (d as SurfaceKind | undefined) ?? 'concrete';
    }
    const desc = RAPIER.ColliderDesc.cuboid(hx, hyy, hzz)
      .setTranslation(cx, cy, cz)
      .setCollisionGroups(WORLD_GROUPS)
      .setFriction(FRICTION);
    if (rotation) desc.setRotation(rotation);
    return this.register(this.live().createCollider(desc), surface);
  }

  /** A fixed triangle mesh, vertices in world space. */
  addStaticMesh(vertices: Float32Array, indices: Uint32Array, surface: SurfaceKind = 'concrete'): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices).setCollisionGroups(WORLD_GROUPS).setFriction(FRICTION);
    return this.register(this.live().createCollider(desc), surface);
  }

  /** The same as `addStaticMesh`, under the name a server would look for. */
  addStaticTrimesh(vertices: Float32Array, indices: Uint32Array, surface: SurfaceKind = 'concrete'): RAPIER.Collider {
    return this.addStaticMesh(vertices, indices, surface);
  }

  /**
   * One sloped slab from (ax, ay, az) to (bx, by, bz), `width` across, its top on that line: the collider `Kit.ramp`
   * makes, for a server that needs one with no kit.
   */
  addRamp(
    ax: number, ay: number, az: number, bx: number, by: number, bz: number, width: number, thick = 0.8,
    surface: SurfaceKind = 'concrete',
  ): RAPIER.Collider {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
    const yaw = Math.atan2(-dz, dx), pitch = Math.atan2(dy, flat);
    // Ry(yaw) * Rz(pitch), the frame Kit.along pushes.
    const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
    const q = { x: sy * sp, y: sy * cp, z: cy * sp, w: cy * cp };
    // The slab's middle sits half its thickness under the line, along the frame's own down.
    const ux = -Math.cos(yaw) * Math.sin(pitch), uy = Math.cos(pitch), uz = Math.sin(yaw) * Math.sin(pitch);
    const h = thick / 2;
    return this.addStaticBox(
      (ax + bx) / 2 - ux * h, (ay + by) / 2 - uy * h, (az + bz) / 2 - uz * h, len / 2, h, width / 2, q, surface,
    );
  }

  /** Records a surface kind for a collider made outside this class. */
  register(collider: RAPIER.Collider, surface: SurfaceKind): RAPIER.Collider {
    this.surfaces.set(collider.handle, surface);
    this.stale = true;
    return collider;
  }

  surfaceOf(collider: RAPIER.Collider | number): SurfaceKind {
    return this.surfaces.get(typeof collider === 'number' ? collider : collider.handle) ?? 'concrete';
  }

  markNoClimb(collider: RAPIER.Collider): void {
    this.noClimb.add(collider.handle);
  }

  climbable(collider: RAPIER.Collider | null): boolean {
    return !collider || !this.noClimb.has(collider.handle);
  }

  // ---- server queries -----------------------------------------------------------------------------------------

  /**
   * The first thing in `mask` (the solid world, by default) along a ray, or null. `dir` need not be unit length.
   * `excludeHandle` skips one collider. Pass `out` to reuse a result on a hot path.
   */
  castRay(
    origin: Vec3Like, dir: Vec3Like, maxDist: number, excludeHandle?: number, out?: HeadlessRayHit, mask: number = CG.World,
  ): HeadlessRayHit | null {
    const len = Math.hypot(dir.x, dir.y, dir.z);
    if (!(len > 0) || !(maxDist > 0)) return null;
    const world = this.fresh();
    const d = this.dir;
    d.x = dir.x / len; d.y = dir.y / len; d.z = dir.z / len;
    this.ray.origin = origin;
    this.ray.dir = d;
    const skip = excludeHandle === undefined ? undefined : world.colliders.get(excludeHandle) ?? undefined;
    const hit = world.castRayAndGetNormal(this.ray, maxDist, true, undefined, queryGroups(mask), skip);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    const res = out ?? { hit: true, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
    res.hit = true;
    res.dist = t;
    res.point.x = origin.x + d.x * t; res.point.y = origin.y + d.y * t; res.point.z = origin.z + d.z * t;
    res.normal.x = hit.normal.x; res.normal.y = hit.normal.y; res.normal.z = hit.normal.z;
    res.colliderHandle = hit.collider.handle;
    return res;
  }

  /** True when nothing solid stands between `a` and `b`. A point inside a wall sees nothing. */
  hasLineOfSight(a: Vec3Like, b: Vec3Like, mask: number = CG.World): boolean {
    const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len <= SIGHT_SLACK) return true;
    const world = this.fresh();
    const d = this.dir;
    d.x = dx / len; d.y = dy / len; d.z = dz / len;
    this.ray.origin = a;
    this.ray.dir = d;
    return world.castRay(this.ray, len - SIGHT_SLACK, true, undefined, queryGroups(mask)) === null;
  }

  /** Height of the first floor under (x, startY, z), looking no further down than `maxDrop`. Null when there is none. */
  groundHeightAt(x: number, z: number, startY: number, maxDrop: number, mask: number = CG.World): number | null {
    if (!(maxDrop > 0)) return null;
    const world = this.fresh();
    const o = this.origin, d = this.dir;
    o.x = x; o.y = startY; o.z = z;
    d.x = 0; d.y = -1; d.z = 0;
    this.ray.origin = o;
    this.ray.dir = d;
    const hit = world.castRay(this.ray, maxDrop, true, undefined, queryGroups(mask));
    return hit ? startY - hit.timeOfImpact : null;
  }

  colliderCount(): number {
    return this.disposed ? 0 : this.world.colliders.len();
  }

  /**
   * Brings the query tree up to date with the colliders. The queries above do it themselves when the count of colliders
   * has changed; call it after moving one, or after swapping one for another.
   */
  flushQueries(): void {
    const world = this.live();
    world.timestep = 1 / 240;
    world.step();
    this.seen = world.colliders.len();
    this.stale = false;
  }

  /** Frees the WASM world. Nothing else may be called after it but `colliderCount` and `dispose`. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.preStep.clear();
    this.radialListeners.clear();
    this.surfaces.clear();
    this.noClimb.clear();
    this.capsules.clear();
    this.anchor = null;
    this.world.free();
  }

  private live(): RAPIER.World {
    if (this.disposed) throw new Error('HeadlessPhysics: used after dispose()');
    return this.world;
  }

  /** The world, with its query tree current. */
  private fresh(): RAPIER.World {
    const world = this.live();
    if (this.stale || world.colliders.len() !== this.seen) this.flushQueries();
    return world;
  }

  // ---- the rest of PhysicsSystem, so game code that takes one runs on the server ------------------------------

  /** One step of `dt` seconds, as given: a server ticks at a fixed rate and wants no sub-steps chosen for it. */
  step(dt: number): void {
    if (!(dt > 0)) return;
    const world = this.live();
    const started = performance.now();
    world.timestep = dt;
    for (const hook of this.preStep) hook(dt);
    world.step();
    this.seen = world.colliders.len();
    this.stale = false;
    this.stepMs = performance.now() - started;
  }

  get anchorBody(): RAPIER.RigidBody {
    return (this.anchor ??= this.live().createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number = CG.World): RayHit | null {
    const out: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
    return this.raycastInto(origin, dir, maxDist, mask, out) ? out : null;
  }

  /** As the game's: `dir` is taken as unit length, and nothing is allocated. */
  raycastInto(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number, out: RayHit): boolean {
    const world = this.fresh();
    this.ray.origin = origin;
    this.ray.dir = dir;
    const hit = world.castRayAndGetNormal(this.ray, maxDist, true, undefined, queryGroups(mask));
    if (!hit) return false;
    out.point.copy(origin).addScaledVector(dir, hit.timeOfImpact);
    out.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    out.distance = hit.timeOfImpact;
    out.surface = this.surfaceOf(hit.collider);
    out.collider = hit.collider;
    return true;
  }

  private capsule(radius: number, halfHeight: number): RAPIER.Capsule {
    const key = Math.round(radius * 10000) * 16777216 + Math.round(halfHeight * 10000);
    let shape = this.capsules.get(key);
    if (!shape) this.capsules.set(key, (shape = new RAPIER.Capsule(halfHeight, radius)));
    return shape;
  }

  sweepCapsule(
    from: THREE.Vector3, radius: number, halfHeight: number, motion: THREE.Vector3, mask: number = CG.World,
  ): { fraction: number; point: THREE.Vector3; normal: THREE.Vector3; collider: RAPIER.Collider } | null {
    const hit = this.fresh().castShape(
      from, this.identity, motion, this.capsule(radius, halfHeight), 0, 1, true, undefined, queryGroups(mask),
    );
    if (!hit) return null;
    return {
      fraction: hit.time_of_impact,
      point: new THREE.Vector3(hit.witness1.x, hit.witness1.y, hit.witness1.z),
      normal: new THREE.Vector3(hit.normal1.x, hit.normal1.y, hit.normal1.z),
      collider: hit.collider,
    };
  }

  overlapCapsule(center: THREE.Vector3, radius: number, halfHeight: number, mask: number = CG.World): boolean {
    return this.fresh().intersectionWithShape(
      center, this.identity, this.capsule(radius, halfHeight), undefined, queryGroups(mask),
    ) !== null;
  }

  radialImpulse(center: THREE.Vector3, radius: number, strength: number): void {
    for (const listener of this.radialListeners) listener(center, radius, strength);
    const ball = (this.radialBall ??= new RAPIER.Ball(radius));
    ball.radius = radius;
    const bodies = new Map<number, RAPIER.RigidBody>();
    this.fresh().intersectionsWithShape(center, this.identity, ball, collider => {
      const body = collider.parent();
      if (body && body.isDynamic()) bodies.set(body.handle, body);
      return true;
    }, undefined, queryGroups(CG.Ragdoll | CG.Gib | CG.Debris));
    // Rapier loses impulses applied from inside its own query, so they go on once it has returned.
    for (const body of bodies.values()) {
      const t = body.translation();
      const x = t.x - center.x, y = t.y - center.y + (strength >= 0 ? 0.5 : 0), z = t.z - center.z;
      const d = Math.hypot(x, y, z);
      const left = Math.abs(strength) * Math.max(0, 1 - d / radius);
      const push = Math.sign(strength) * Math.min(left, Math.min(MAX_BLAST_SPEED, left * DEBRIS_SPEED) * body.mass());
      const k = push / Math.max(d, 0.2);
      body.applyImpulse({ x: x * k, y: y * k, z: z * k }, true);
    }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The kit
// ---------------------------------------------------------------------------------------------------------------

/**
 * A `Geo` that keeps the frame stack (`push`, `pop`, `m`) and writes no vertex. `use` and `tint` are left as they
 * are: they only set a few fields.
 */
class NullGeo extends Geo {
  override quad(): void {}
  override tri(): void {}
  override grid(): void {}
  override gridStep(): void {}
  override box(): void {}
  override slab(): void {}
  override bevel(): void {}
  override cyl(): void {}
  override lathe(): void {}
  override sweep(): void {}
  override tube(): void {}
  override quadUV(): void {}
  override quadRect(): void {}
  override fan(): void {}
}

/** Every public member of `Voxels`, doing nothing, without its 14 MB grid. `tsc` fails here if `Voxels` grows one. */
class NullVoxels implements Pick<Voxels, keyof Voxels> {
  readonly data = new Uint8Array(0);
  grid() { return { data: this.data, origin: [0, 0, 0] as const, dims: [0, 0, 0] as const }; }
  isSolid(): boolean { return false; }
  fillBox(): void {}
  fillTriangles(): void {}
  fillCylinder(): void {}
  buildMips(): void {}
  bakeBucket(): void {}
  async bake(): Promise<void> {}
}

/**
 * The real `Kit` with nothing to draw on. Every builder is inherited, so a collider lands where the browser's does.
 * (The base class still makes its own `Geo` and `Voxels` first, which are dropped at once; the voxel grid's pages are
 * never written, so it costs no real memory.)
 */
export class HeadlessKit extends Kit {
  override readonly geo: Geo = new NullGeo();
  override readonly vox: Voxels = new NullVoxels() as unknown as Voxels;

  constructor(readonly headless: HeadlessPhysics) {
    super(headless);
  }

  /** Lamps light nothing on a server. `lampBar` and `mast` still run, for the mast's collider. */
  override light(_x: number, _y: number, _z: number, _color: LampColor | number, _intensity: number, _radius: number): void {}
}

/** A `Kit` for `author*(kit, spec)` on the server: every collider, in `physics`, and no geometry. */
export function createHeadlessKit(physics: HeadlessPhysics): HeadlessKit {
  return new HeadlessKit(physics);
}

// ---------------------------------------------------------------------------------------------------------------
// The spec and the load
// ---------------------------------------------------------------------------------------------------------------

/** A box by its corners, the way the map files export their bounds, or a `THREE.Box3`. */
export type BoundsLike =
  | THREE.Box3
  | { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number };

/** A `MapSpec` that also remembers the map's playable bounds, which the browser keeps on `MapDef`. */
export type HeadlessMapSpec = MapSpec & { readonly bounds: THREE.Box3 | null };

const toBox = (b: BoundsLike): THREE.Box3 =>
  b instanceof THREE.Box3
    ? b.clone()
    : new THREE.Box3(new THREE.Vector3(b.x0, b.y0, b.z0), new THREE.Vector3(b.x1, b.y1, b.z1));

/**
 * The spec an `author*(kit, spec)` fills in: spawns, zones, pickup spots, jump pads, structures. It is the game's own
 * `MapSpec`, which holds plain data. `bounds` is kept on it for the server's kill plane and spawn checks.
 */
export function createHeadlessMapSpec(bounds?: BoundsLike | null): HeadlessMapSpec {
  const spec = new MapSpec() as MapSpec & { bounds: THREE.Box3 | null };
  spec.bounds = bounds ? toBox(bounds) : null;
  return spec;
}

/** What a map is made by: a row of `MapDef` (world/map/maps.ts) fits, and so does a bare author function. */
export interface HeadlessMapSource {
  stages?: readonly { label?: string; run(k: Kit, spec: MapSpec): void }[];
  author?(k: Kit, spec: MapSpec): void;
}

export interface HeadlessMapReport {
  /** Colliders the kit made: the number `World.report.colliders` gives in the browser. */
  colliders: number;
  /** Every collider in the world, with any an author made without the kit. */
  worldColliders: number;
  ms: number;
}

/**
 * Builds a map into the kit's physics in the order `World.build` does (the stages, then the author), and leaves the
 * queries ready.
 */
export function authorHeadlessMap(kit: HeadlessKit, spec: MapSpec, map: HeadlessMapSource): HeadlessMapReport {
  const started = performance.now();
  resetSignAtlas();
  resetStencilAtlas();
  for (const stage of map.stages ?? []) stage.run(kit, spec);
  map.author?.(kit, spec);
  kit.headless.flushQueries();
  return { colliders: kit.colliders, worldColliders: kit.headless.colliderCount(), ms: performance.now() - started };
}
