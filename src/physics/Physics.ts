/**
 * Rapier wrapper. All rigid-body work (ragdolls, gibs, debris) and all world queries go through here.
 *
 * Stepping: the world follows ctx.time.dt, so slow-mo slows physics down. The timestep is set from the
 * accumulated world time instead of a fixed 1/60, which keeps motion smooth at 25% speed.
 */
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type PhysicsSystem, type RadialBand, type RadialListener, type RayHit, type SurfaceKind } from '../core/contracts';
import { DevFlags } from '../core/devflags';

/** Rapier group word: memberships in the high 16 bits, filter in the low 16 bits. */
export const groups = (membership: number, filter: number): number => ((membership & 0xffff) << 16) | (filter & 0xffff);
/**
 * Filter word for a query that should hit everything in `mask`. With CG.Air in it, the invisible containment is not met. With CG.Sturdy,
 * or CG.Barrier (the player's own movement), slight things that stop only rounds are not, nor what hangs across a window (CG.Hung).
 */
const queryGroups = (mask: number): number => groups(mask & CG.Air ? CG.Air : mask & (CG.Sturdy | CG.Barrier) ? 0xffff & ~(CG.Sturdy | CG.Hung) : 0xffff, mask);

/** A body with this as its userData is thrown by whoever owns it, from `radialListeners`. radialImpulse skips it. */
export const OWN_BLAST = { ownBlast: true };

const MAX_STEP = 1 / 60;
/**
 * How far over `MAX_STEP` a frame may run and still be one step (`DevFlags.oneStep`, off unless `?onestep=1` or the dev panel's row: none). A 60 Hz screen's
 * frames read 16.6 to 16.8 ms, and every one a hair over 1/60 s was cut in two steps of 8.4 ms: measured in a heavy fight
 * (tools/scripts/gore-cost.mjs), 1.57 world steps a frame, each costing as much as one whole one. Every test and every
 * frozen-clock picture feeds exactly 1/60 s and has always taken one step; so does a 120 or 144 Hz screen.
 */
const STEP_SLACK = 1.06;
const MIN_STEP = 1 / 240;
const MAX_SUBSTEPS = 4;
export const GRAVITY = -19;
/** Fastest a blast can throw any dynamic body, in m/s. */
const MAX_BLAST_SPEED = 16;
/**
 * Speed a light piece takes per unit of strength left after falloff. Speed has to follow the blast and not the piece's
 * mass: on a 0.2 kg chunk a Juggernaut's footstep is already past any sensible cap, and every chunk nearby would leave
 * as fast as if a rocket had hit it.
 */
const DEBRIS_SPEED = 0.2;

/**
 * Rapier's wrapper looks through every collider on the map for each body that goes: 0.8 ms apiece on the Office, and a crash or a
 * collapse retires dozens in a frame. Only the body's own colliders can have gone with it, so only those are let go.
 */
function quickRemoval(world: RAPIER.World): void {
  const { colliders } = world, remove = world.removeRigidBody.bind(world), all = colliders.unmapRemovedColliders.bind(colliders);
  const own: number[] = [], mine = () => { for (const handle of own) colliders.unmap(handle); };
  world.removeRigidBody = body => {
    if (!body.isValid()) return;
    own.length = 0;
    for (let i = body.numColliders(); i-- > 0;) own.push(body.collider(i).handle);
    colliders.unmapRemovedColliders = mine;
    try { remove(body); } finally { colliders.unmapRemovedColliders = all; }
  };
}

/**
 * After every step the wrapper walks every body and collider in the world twice, to find ones the engine made or dropped by itself.
 * Only soft bodies do that, and there are none: whatever is made or removed here goes through the wrapper, which books it on the
 * spot. On the Office that walk was 6,000 colliders and most of what a quiet step cost.
 */
function quietStep(world: RAPIER.World): void {
  const book = world.mapNewSoftBodies.bind(world);
  world.mapNewSoftBodies = () => { if (world.softBodies.len() > 0) book(); };
}

export class Physics implements PhysicsSystem {
  readonly R = RAPIER;
  world!: RAPIER.World;
  /** Run before every sub-step, with the timestep. Used for ragdoll joint limits. */
  readonly preStep = new Set<(dt: number, fraction?: number) => void>();

  /** Told about every radialImpulse before it is applied, so frozen corpses can wake and take it. */
  readonly radialListeners = new Set<RadialListener>();
  /**
   * The listeners that throw things themselves and so must hear each band of a travelling blast wave (`radialBand`) as its
   * front reaches them. A listener in both sets hears a wave band by band and never as a whole; one only in
   * `radialListeners` hears a wave once, when it starts, as any other blast.
   */
  readonly bandListeners = new Set<RadialListener>();
  /** Wall time of the last step(), for budget checks. Never feeds gameplay. */
  stepMs = 0;
  /** True when the last step() call actually ran at least one physics sub-step (accumulator >= MIN_STEP). */
  stepped = false;
  /** Cached vertical gravity, synced at the start of every step() to avoid repeated WASM reads. */
  gravityY = GRAVITY;

  private surfaces = new Map<number, SurfaceKind>();
  private readonly runStops = new Set<number>();
  private noClimb = new Set<number>();
  private accumulator = 0;
  private ray!: RAPIER.Ray;
  private capsules = new Map<number, RAPIER.Capsule>();
  private readonly identity = { x: 0, y: 0, z: 0, w: 1 };
  private readonly hitPoint = new THREE.Vector3();
  private readonly radialSeen = new Set<number>();
  private readonly radialVec = new THREE.Vector3();
  private readonly radialBodies: RAPIER.RigidBody[] = [];
  private readonly radialT = { x: 0, y: 0, z: 0 };
  private radialBall: RAPIER.Ball | null = null;
  /** Body handle to the wave (`RadialBand.id`) that last threw it, so a wave throws a body once. Emptied when it grows. */
  private readonly bandThrown = new Map<number, number>();
  private anchor: RAPIER.RigidBody | null = null;

  /** Must finish before any other physics call. */
  static async create(): Promise<Physics> {
    await RAPIER.init();
    const p = new Physics();
    p.world = new RAPIER.World({ x: 0, y: GRAVITY, z: 0 });
    p.world.numSolverIterations = 4;
    quickRemoval(p.world);
    quietStep(p.world);
    p.ray = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
    return p;
  }

  init(_ctx: Ctx): void {}

  /** A fixed body at the origin, so a world-anchored joint can give its anchor in world coordinates. */
  get anchorBody(): RAPIER.RigidBody {
    return (this.anchor ??= this.world.createRigidBody(RAPIER.RigidBodyDesc.fixed()));
  }

  step(dt: number): void {
    this.stepped = false;
    this.gravityY = this.world.gravity.y;
    this.accumulator += dt;
    if (this.accumulator < MIN_STEP) return;
    this.stepped = true;
    const started = performance.now();
    const longest = DevFlags.oneStep ? MAX_STEP * STEP_SLACK : MAX_STEP;
    const substeps = Math.min(MAX_SUBSTEPS, Math.ceil(this.accumulator / longest));
    const h = Math.min(this.accumulator / substeps, longest);
    this.world.timestep = h;
    for (let i = 0; i < substeps; i++) {
      for (const hook of this.preStep) hook(h, (i + 1) / substeps);
      this.world.step();
    }
    this.accumulator = 0;
    this.stepMs = performance.now() - started;
  }

  raycast(origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number = CG.World,
    include?: (collider: RAPIER.Collider) => boolean): RayHit | null {
    this.ray.origin = origin;
    this.ray.dir = dir;
    const hit = this.world.castRayAndGetNormal(this.ray, maxDist, true, undefined, queryGroups(mask), undefined, undefined, include);
    if (!hit) return null;
    const distance = hit.timeOfImpact;
    return {
      point: new THREE.Vector3().copy(origin).addScaledVector(dir, distance),
      normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z),
      distance,
      surface: this.surfaceOf(hit.collider),
      collider: hit.collider,
    };
  }

  raycastInto(
    origin: THREE.Vector3, dir: THREE.Vector3, maxDist: number, mask: number, out: RayHit, filterFlags?: number,
  ): boolean {
    this.ray.origin = origin;
    this.ray.dir = dir;
    const hit = this.world.castRayAndGetNormal(this.ray, maxDist, true, filterFlags, queryGroups(mask));
    if (!hit) return false;
    const distance = hit.timeOfImpact;
    out.point.copy(origin).addScaledVector(dir, distance);
    out.normal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    out.distance = distance;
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
    from: THREE.Vector3, radius: number, halfHeight: number, motion: THREE.Vector3, mask: number = CG.World, stopAtPenetration = true,
  ): { fraction: number; point: THREE.Vector3; normal: THREE.Vector3; collider: RAPIER.Collider } | null {
    const hit = this.world.castShape(
      from, this.identity, motion, this.capsule(radius, halfHeight), 0, 1, stopAtPenetration, undefined, queryGroups(mask),
    );
    if (!hit) return null;
    // World.castShape reports witness1/normal1 on the hit collider, in world space.
    return {
      fraction: hit.time_of_impact,
      point: this.hitPoint.set(hit.witness1.x, hit.witness1.y, hit.witness1.z).clone(),
      normal: new THREE.Vector3(hit.normal1.x, hit.normal1.y, hit.normal1.z),
      collider: hit.collider,
    };
  }

  overlapCapsule(center: THREE.Vector3, radius: number, halfHeight: number, mask: number = CG.World): boolean {
    return (
      this.world.intersectionWithShape(center, this.identity, this.capsule(radius, halfHeight), undefined, queryGroups(mask)) !== null
    );
  }

  addStaticBox(center: THREE.Vector3, halfExtents: THREE.Vector3, rotation: THREE.Quaternion | null, surface: SurfaceKind): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.cuboid(halfExtents.x, halfExtents.y, halfExtents.z)
      .setTranslation(center.x, center.y, center.z)
      .setCollisionGroups(groups(CG.World, 0xffff))
      .setFriction(0.8);
    if (rotation) desc.setRotation(rotation);
    return this.register(this.world.createCollider(desc), surface);
  }

  addStaticMesh(vertices: Float32Array, indices: Uint32Array, surface: SurfaceKind): RAPIER.Collider {
    const desc = RAPIER.ColliderDesc.trimesh(vertices, indices)
      .setCollisionGroups(groups(CG.World, 0xffff))
      .setFriction(0.8);
    return this.register(this.world.createCollider(desc), surface);
  }

  /** Records a surface kind for a collider made outside this class. */
  register(collider: RAPIER.Collider, surface: SurfaceKind): RAPIER.Collider {
    this.surfaces.set(collider.handle, surface);
    return collider;
  }

  surfaceOf(collider: RAPIER.Collider): SurfaceKind {
    return this.surfaces.get(collider.handle) ?? 'concrete';
  }

  markNoClimb(collider: RAPIER.Collider): void {
    this.noClimb.add(collider.handle);
  }

  climbable(collider: RAPIER.Collider | null): boolean {
    return !collider || !this.noClimb.has(collider.handle);
  }

  markRunStop(collider: RAPIER.Collider): void {
    this.runStops.add(collider.handle);
  }

  runnable(collider: RAPIER.Collider | null): boolean {
    return !collider || !this.runStops.has(collider.handle);
  }

  /** Call after creating static geometry so queries see it before the first step. */
  flushQueries(): void {
    this.world.timestep = MIN_STEP;
    this.world.step();
  }

  radialImpulse(center: THREE.Vector3, radius: number, force: number): void {
    const strength = force * DevFlags.force;
    for (const listener of this.radialListeners) listener(center, radius, strength);
    this.throwLoose(center, radius, strength, null);
  }

  /**
   * One step of a blast wave that travels: the bodies its front passed in this step (`band.inner` to `band.outer` metres
   * out) are thrown, with the falloff of the whole `radius`, so a body is thrown when the wall reaches it and not when the
   * charge goes off. Call it with bands that follow one another from 0 outward.
   */
  radialBand(center: THREE.Vector3, radius: number, force: number, band: RadialBand): void {
    const strength = force * DevFlags.force;
    if (band.inner <= 0) {
      for (const listener of this.radialListeners) if (!this.bandListeners.has(listener)) listener(center, radius, strength);
    }
    for (const listener of this.bandListeners) listener(center, radius, strength, band);
    this.throwLoose(center, radius, strength, band);
  }

  private throwLoose(center: THREE.Vector3, radius: number, strength: number, band: RadialBand | null): void {
    const reach = band ? Math.min(radius, band.outer) : radius;
    const ball = (this.radialBall ??= new RAPIER.Ball(reach));
    ball.radius = reach;
    const top = MAX_BLAST_SPEED * (band?.top ?? 1);
    const thrown = this.bandThrown;
    if (band && band.inner <= 0 && thrown.size > 4096) thrown.clear();
    const seen = this.radialSeen;
    seen.clear();
    // A wave's ragdolls are gore's to throw, each chain whole and once (`bandListeners`): here, part by part as the front
    // crossed a body, the near half left before the far half.
    const mask = band ? CG.Gib | CG.Debris : CG.Ragdoll | CG.Gib | CG.Debris;
    const impulse = this.radialVec;
    const scratch = this.radialT;
    const bodies = this.radialBodies;
    bodies.length = 0;
    this.world.intersectionsWithShape(center, this.identity, ball, collider => {
      const body = collider.parent();
      if (!body || seen.has(body.handle) || !body.isDynamic() || body.userData === OWN_BLAST) return true;
      seen.add(body.handle);
      bodies.push(body);
      return true;
    }, undefined, queryGroups(mask));
    // Rapier loses impulses applied from inside its own query, so they go on once it has returned.
    for (const body of bodies) {
      const t = body.translation(scratch);
      const liftY = strength >= 0 ? 0.5 : 0;
      impulse.set(t.x - center.x, t.y - center.y + liftY, t.z - center.z);
      const d = impulse.length();
      if (band) {
        if (d < band.inner || d >= band.outer || thrown.get(body.handle) === band.id) continue;
        thrown.set(body.handle, band.id);
      }
      const falloff = Math.max(0, 1 - d / radius);
      // Black Sun pulls with a negative strength, so the ceiling works on the size of the push.
      const left = Math.abs(strength) * falloff;
      const push = Math.sign(strength) * Math.min(left, Math.min(top, left * DEBRIS_SPEED) * body.mass());
      impulse.multiplyScalar(push / Math.max(d, 0.2));
      body.applyImpulse(impulse, true);
    }
    bodies.length = 0;
  }

  coneImpulse(origin: THREE.Vector3, dir: THREE.Vector3, range: number, cosHalf: number, speed: number): number {
    const reach = range * 0.5;
    const ball = (this.radialBall ??= new RAPIER.Ball(reach));
    ball.radius = reach;
    const seen = this.radialSeen;
    seen.clear();
    const bodies = this.radialBodies;
    bodies.length = 0;
    const scratch = this.radialT;
    const at = this.radialVec.copy(origin).addScaledVector(dir, reach);
    this.world.intersectionsWithShape(at, this.identity, ball, collider => {
      const body = collider.parent();
      if (!body || seen.has(body.handle) || !body.isDynamic() || body.userData === OWN_BLAST) return true;
      seen.add(body.handle);
      bodies.push(body);
      return true;
    }, undefined, queryGroups(CG.Ragdoll | CG.Gib | CG.Debris));
    // Rapier loses what is applied from inside its own query, so the throw goes on once it has returned.
    let thrown = 0;
    const v = this.radialVec;
    for (const body of bodies) {
      const t = body.translation(scratch);
      v.set(t.x - origin.x, t.y - origin.y, t.z - origin.z);
      const d = v.length();
      if (d > range || (d > 1.2 && v.dot(dir) / d < cosHalf)) continue;
      if (d > 1e-4) v.divideScalar(d);
      else v.copy(dir);
      // Away from the muzzle, leaning to the cone's axis, and up enough to clear the floor.
      v.lerp(dir, 0.5);
      v.y = Math.max(v.y, 0) + 0.3;
      v.normalize().multiplyScalar(speed * DevFlags.force * (1 - 0.6 * Math.min(1, d / range)));
      body.setLinvel(v, true);
      thrown++;
    }
    bodies.length = 0;
    return thrown;
  }
}
