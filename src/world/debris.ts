/**
 * Pieces of a structure that fly when it falls: a shack's boards, sheets, posts and roof, and lumps off a wall. Each has a Rapier body
 * while it moves (it tumbles, piles on the others and gets thrown again by the next blast through Physics.radialImpulse), then gives
 * its body back and lies as a still instance until it shrinks away. Instanced by material and fracture profile, so a field of wreckage
 * is a handful of draw calls. Capped twice: bodies alive at once, and pieces per material (the oldest makes room). A blast near
 * wreckage that has come to rest throws it again (Physics.radialListeners), so a pile of boards can be blown about.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type RadialBand, type RadialListener } from '../core/contracts';
import { wetFields } from '../gore/wetBindings';
import { propContacts } from '../gore/restProps';
import { supported } from '../gore/support';
import { groups } from '../physics/Physics';
import { FloorWatch } from './floorWatch';
import { Geo, type Mat } from './kit/geo';

export type DebrisMat = 'plywood' | 'rust' | 'steelDark' | 'concrete' | 'plaster' | 'glass' | 'dirt';
const MATS: readonly DebrisMat[] = ['plywood', 'rust', 'steelDark', 'concrete'];

export const DebrisTuning = {
  /** Bodies moving at once. Past this a new piece retires an old one instead of suspending it in midair. */
  maxBodies: 90,
  /** Pieces per material, moving or still. */
  capacity: 160,
  /** Seconds slow before a body is dropped, and the longest any piece flies. */
  settle: 0.6,
  maxFlight: 8,
  /** Seconds a still piece lies about, then how long it takes to shrink away. */
  linger: 16,
  shrink: 1.2,
  density: { plywood: 500, rust: 1400, steelDark: 2000, concrete: 2200, plaster: 900, glass: 2500, dirt: 1500 } as Record<DebrisMat, number>,
  restitution: 0.18,
  friction: 0.85,
};

/** A unit-space shard with a closed contact hull. X follows the grain, Z is the thin axis. */
export interface ShardProfile {
  geometry: THREE.BufferGeometry;
  hull: Float32Array;
}

interface Batch {
  mesh: THREE.InstancedMesh;
  active: Piece[];
  hull?: Float32Array;
  lo: number;
  hi: number;
  colorDirty: boolean;
}

export interface Piece {
  batch: Batch;
  mat: DebrisMat;
  slot: number;
  body: RAPIER.RigidBody | null;
  alive: boolean;
  born: number;
  sequence: number;
  still: number;
  restedAt: number;
  restingIndex: number;
  r: number;
  g: number;
  b: number;
  burnTimer: number;
  heatClock: number;
  readonly half: THREE.Vector3;
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
  readonly v: THREE.Vector3;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Resting scraps looked under in one frame after a floor has gone. */
const LOOKS = 24;
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const _c = new THREE.Color();
const _v = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _rotation = new THREE.Quaternion();
const _length = new THREE.Vector3(), _width = new THREE.Vector3(), _normal = new THREE.Vector3();

/** Sort axes, keeping a right-handed frame. Wide sheet folds have depth even when the metal is thin. */
function orient(c: Piece, q: THREE.Quaternion, half: THREE.Vector3): void {
  const a = half.x >= half.y && half.x >= half.z ? 0 : half.y >= half.z ? 1 : 2;
  const u = (a + 1) % 3, v = (a + 2) % 3;
  const b = half.getComponent(u) >= half.getComponent(v) ? u : v;
  _length.set(0, 0, 0).setComponent(a, 1);
  _width.set(0, 0, 0).setComponent(b, 1);
  _normal.crossVectors(_length, _width);
  c.q.copy(q).multiply(_rotation.setFromRotationMatrix(_basis.makeBasis(_length, _width, _normal)));
  c.half.set(half.getComponent(a), half.getComponent(b), half.getComponent(3 - a - b));
  if (c.mat === 'rust' || c.mat === 'steelDark') c.half.z = Math.max(c.half.z, c.half.y * 0.18);
}

export class Debris {
  /** Its own group: the map adds it beside the structures' chunks. */
  readonly root = new THREE.Group();
  /** Set while a round is at a wall: what it knocks loose is listed here. */
  noting: Piece[] | null = null;
  private readonly batches = new Map<DebrisMat, Batch[]>();
  private readonly free = new Map<DebrisMat, Piece[]>();
  /** Optional map-supplied shapes. All variants share one capacity and body budget. */
  profiles?: (mat: DebrisMat) => ShardProfile[] | undefined;
  private readonly moving: Piece[] = [];
  private readonly resting: Piece[] = [];
  private readonly all: Piece[] = [];
  private time = 0;
  private ready = false;
  private sequence = 0;
  private nextContact = 0;
  private wakes = 0;
  private readonly floors = new FloorWatch();
  /** Resting pieces still to look under since a floor went. */
  private unrested = 0;
  private readonly hear: RadialListener = (c, r, s, band) => this.blast(c, r, s, band);

  /** `mats` are the materials this pool throws; the walls' own four by default. */
  constructor(private readonly ctx: Ctx, private readonly material: (m: Mat) => THREE.Material, readonly mats: readonly DebrisMat[] = MATS) {
    this.root.name = 'debris';
    this.root.matrixAutoUpdate = false;
    this.root.updateMatrix();
    ctx.physics.radialListeners?.add(this.hear);
    ctx.physics.bandListeners?.add(this.hear);
  }

  /** Pre-builds instanced meshes during world load so the first explosion doesn't stall on allocation/compile. */
  warm(): void {
    this.ensure();
  }

  /** Disturb loose scraps only. Reserve body slots for destruction and never relight old fuel. */
  scatter(at: THREE.Vector3, radius: number, speed: number): void {
    if (!this.resting.length || radius <= 0 || speed <= 0) return;
    for (let i = this.resting.length - 1; i >= 0; i--) {
      if (this.wakes >= 3 || this.moving.length >= DebrisTuning.maxBodies - 8) break;
      const c = this.resting[i]!;
      if (c.burnTimer > 0 || this.time - c.restedAt < 0.18 || this.time - c.restedAt >= DebrisTuning.linger) continue;
      const d2 = c.p.distanceToSquared(at);
      if (d2 >= radius * radius) continue;
      const mass = 8 * c.half.x * c.half.y * c.half.z * DebrisTuning.density[c.mat];
      if (mass > 12) continue;
      const impulse = speed * (1 - Math.sqrt(d2) / radius) / Math.sqrt(1 + mass * 0.45);
      if (impulse < 0.65) continue;
      _v.subVectors(c.p, at).setY(0).normalize().multiplyScalar(impulse);
      _v.y = impulse * 0.62;
      this.throw(c.mat, c.p, c.q, c.half, _v, 12, undefined, c);
      this.wakes++;
    }
  }

  /** Throws again every resting piece in the blast, out from its middle and up, harder the nearer. */
  private blast(center: THREE.Vector3, radius: number, strength: number, band?: RadialBand): void {
    if (!this.ready || strength <= 0 || this.resting.length === 0) return;
    const rSq = radius * radius;
    for (let i = this.resting.length - 1; i >= 0; i--) {
      const c = this.resting[i]!;
      const dSq = c.p.distanceToSquared(center);
      if (dSq > rSq) continue;
      const d = Math.sqrt(dSq);
      // A travelling wave (Physics.radialBand) throws a piece when its front gets there.
      if (band && (d < band.inner || d >= band.outer)) continue;
      const speed = Math.min(16 * (band?.top ?? 1), strength * 0.15 * (1 - d / radius));
      if (speed < 1) continue;
      if (this.moving.length >= DebrisTuning.maxBodies) break;
      _v.subVectors(c.p, center).setY(0).normalize().multiplyScalar(speed);
      _v.y = speed * (0.5 + Math.random() * 0.4);
      this.throw(c.mat, c.p, c.q, c.half, _v, 10, undefined, c);
    }
  }

  private defaultShape(mat: DebrisMat): THREE.BufferGeometry {
    const geo = new Geo();
    geo.use(mat);
    if (mat === 'glass') {
      // A broken pane narrows to a point instead of throwing square tiles.
      geo.tri(-0.5, -0.5, 0.5, 0.5, -0.5, 0.5, -0.18, 0.5, 0.5);
      geo.tri(0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.18, 0.5, -0.5);
      geo.quad(-0.5, -0.5, -0.5, 0.5, -0.5, -0.5, 0.5, -0.5, 0.5, -0.5, -0.5, 0.5);
      geo.quad(0.5, -0.5, -0.5, -0.18, 0.5, -0.5, -0.18, 0.5, 0.5, 0.5, -0.5, 0.5);
      geo.quad(-0.18, 0.5, -0.5, -0.5, -0.5, -0.5, -0.5, -0.5, 0.5, -0.18, 0.5, 0.5);
    } else {
      const rough = mat === 'dirt' || mat === 'plaster' || mat === 'concrete';
      geo.bevel(0, 0, 0, 0.5, 0.5, 0.5, rough ? 0.14 : 0.035);
    }
    const b = [...geo.buckets.values()][0]!;
    // Break the symmetry of the bevel without splitting shared corners.
    if (mat === 'dirt' || mat === 'plaster' || mat === 'concrete') {
      for (let i = 0; i < b.nv * 3; i += 3) {
        const x = b.p[i]!, y = b.p[i + 1]!, z = b.p[i + 2]!;
        b.p[i] = x * (0.84 + y * 0.31);
        b.p[i + 1] = y * (0.88 - x * z * 0.46);
        b.p[i + 2] = z * (0.80 - x * 0.37);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(b.p.slice(0, b.nv * 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(b.n.slice(0, b.nv * 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(b.uv.slice(0, b.nv * 2), 2));
    g.setAttribute('color', new THREE.BufferAttribute(b.c.slice(0, b.nv * 4), 4, true));
    g.setIndex(new THREE.BufferAttribute(b.nv <= 65535 ? new Uint16Array(b.idx.subarray(0, b.ni)) : b.idx.slice(0, b.ni), 1));
    if (mat === 'dirt' || mat === 'plaster' || mat === 'concrete') g.computeVertexNormals();
    return g;
  }

  private ensure(): void {
    if (this.ready) return;
    this.ready = true;
    for (const mat of this.mats) {
      const shapes = this.profiles?.(mat) ?? [{ geometry: this.defaultShape(mat), hull: undefined }];
      const batches = shapes.map(({ geometry, hull }, index): Batch => {
        const cap = DebrisTuning.capacity;
        const mesh = new THREE.InstancedMesh(geometry, this.material(mat), cap);
        mesh.name = `debris:${mat}` + (index ? `:${index}` : '');
        mesh.matrixAutoUpdate = false;
        mesh.updateMatrix();
        mesh.userData.dynamicShadow = true;
        mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        mesh.frustumCulled = false;
        mesh.castShadow = mat !== 'glass';
        mesh.receiveShadow = true;
        for (let i = 0; i < cap; i++) {
          mesh.setColorAt(i, _c.setScalar(1));
        }
        mesh.count = 0;
        if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        // Nothing to draw until the first piece flies.
        mesh.visible = false;
        this.root.add(mesh);
        return { mesh, hull, active: [], lo: cap, hi: -1, colorDirty: false };
      });
      this.batches.set(mat, batches);
      const pool: Piece[] = Array.from({ length: DebrisTuning.capacity }, () => ({
        mat, batch: batches[0]!, slot: -1, body: null, alive: false, born: 0, sequence: 0, still: 0, restedAt: -1, restingIndex: -1,
        r: 1, g: 1, b: 1, burnTimer: 0, heatClock: 0,
        half: new THREE.Vector3(), p: new THREE.Vector3(), q: new THREE.Quaternion(), v: new THREE.Vector3(),
      }));
      this.free.set(mat, pool);
      this.all.push(...pool);
    }
  }

  private removeResting(c: Piece): void {
    const idx = c.restingIndex;
    if (idx < 0) return;
    const last = this.resting.pop()!;
    if (idx < this.resting.length) {
      this.resting[idx] = last;
      last.restingIndex = idx;
    }
    c.restingIndex = -1;
  }

  private markDirty(batch: Batch, slot: number): void {
    batch.mesh.frustumCulled = false;
    batch.lo = Math.min(batch.lo, slot);
    batch.hi = Math.max(batch.hi, slot);
  }

  private flushDirty(): void {
    for (const batches of this.batches.values()) for (const batch of batches) {
      const { mesh, lo } = batch;
      const hi = Math.min(batch.hi, mesh.count - 1);
      if (hi >= 0 && lo <= hi) {
        // Several simulation steps can run before the renderer consumes the range.
        const attr = mesh.instanceMatrix;
        const pending = attr.updateRanges[0];
        const start = Math.min(lo * 16, pending?.start ?? Infinity);
        const end = Math.max((hi + 1) * 16, pending ? pending.start + pending.count : 0);
        attr.clearUpdateRanges();
        attr.addUpdateRange(start, end - start);
        attr.needsUpdate = true;
      } else if (mesh.count && !mesh.frustumCulled && !Array.isArray(mesh.material) && !mesh.material.transparent) {
        // Moving and shrinking pieces write every step. Once the whole batch rests,
        // bound it once so the view and each shadow camera can independently skip it.
        mesh.computeBoundingSphere();
        mesh.frustumCulled = true;
      }
      batch.lo = DebrisTuning.capacity;
      batch.hi = -1;
      if (batch.colorDirty) {
        batch.colorDirty = false;
        if (mesh.instanceColor && mesh.count > 0) {
          mesh.instanceColor.clearUpdateRanges();
          mesh.instanceColor.addUpdateRange(0, mesh.count * 3);
          mesh.instanceColor.needsUpdate = true;
        }
      }
    }
  }

  /** Throws one fragment of `half` extents from `pos`, turned `q`, at `vel`, spinning up to `spin` rad/s about each axis. */
  throw(
    mat: DebrisMat,
    pos: THREE.Vector3,
    q: THREE.Quaternion,
    half: THREE.Vector3,
    vel: THREE.Vector3,
    spin: number,
    tint?: number | readonly [number, number, number],
    again?: Piece,
    burnSeconds = 0,
  ): void {
    this.ensure();
    const { R, world } = this.ctx.physics;
    const batches = this.batches.get(mat)!;
    const free = this.free.get(mat)!;
    let c: Piece;
    if (again) {
      c = again;
      this.removeResting(c);
    } else {
      if (free.length === 0) {
        // Evict the oldest live piece of this material.
        let oldest: Piece | undefined;
        for (const batch of batches) for (const other of batch.active) {
          if (!oldest || other.sequence < oldest.sequence) oldest = other;
        }
        this.retire(oldest!);
      }
      c = free.pop()!;
      c.batch = batches[this.sequence % batches.length]!;
      c.slot = c.batch.active.length;
      c.batch.active.push(c);
      c.batch.mesh.count = c.batch.active.length;
      if (c.batch.hull) orient(c, q, half);
      else { c.half.copy(half); c.q.copy(q); }
    }
    const { mesh, hull } = c.batch;
    if (this.moving.length >= DebrisTuning.maxBodies) {
      // Removal swaps the tail into the free slot. Pick by age, otherwise each new piece
      // immediately evicts its predecessor and leaves a stack of frozen boards in the sky.
      let oldest = this.moving[0]!;
      for (const other of this.moving) if (other.sequence < oldest.sequence) oldest = other;
      if (oldest.still > 0.12) this.freeze(oldest);
      else this.retire(oldest);
    }
    // A thin board would slip through the floor's contact in one step at speed; it is thrown a little thicker than it looks.
    const hx = Math.max(c.half.x, 0.03), hy = Math.max(c.half.y, 0.03), hz = Math.max(c.half.z, 0.03);
    // Chips stay cheap. Large shards balance on their actual chipped edges when they land.
    let shape: RAPIER.ColliderDesc | null = null;
    if (hull && hx > 0.15) {
      const vertices = new Float32Array(hull.length);
      for (let i = 0; i < hull.length; i += 3) {
        vertices[i] = hull[i]! * 2 * hx;
        vertices[i + 1] = hull[i + 1]! * 2 * hy;
        vertices[i + 2] = hull[i + 2]! * 2 * hz;
      }
      shape = R.ColliderDesc.convexHull(vertices);
    }
    const body = world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pos.x, pos.y, pos.z)
        .setRotation(c.q)
        .setLinvel(vel.x, vel.y, vel.z)
        .setAngvel({ x: (Math.random() - 0.5) * spin, y: (Math.random() - 0.5) * spin, z: (Math.random() - 0.5) * spin })
        .setLinearDamping(0.05)
        .setAngularDamping(0.6),
    );
    const collider = world.createCollider(
      (shape ?? R.ColliderDesc.cuboid(hx, hy, hz))
        .setDensity(DebrisTuning.density[mat])
        .setFriction(DebrisTuning.friction)
        .setRestitution(DebrisTuning.restitution)
        .setCollisionGroups(groups(CG.Debris, CG.World | CG.Debris)),
      body,
    );
    const wet = wetFields.get(this.ctx.physics);
    const inert = burnSeconds <= 0 && (!again || again.burnTimer <= 0);
    propContacts.get(this.ctx.physics)?.watch(collider, Math.hypot(hx, hy, hz), inert);
    wet?.bind(collider, c.p, c.q);
    if (again) wet?.release(c, collider);
    c.body = body;
    this.noting?.push(c);
    c.alive = true;
    c.born = this.time;
    c.sequence = ++this.sequence;
    c.still = 0;
    c.restedAt = -1;
    c.burnTimer = Math.max(again ? c.burnTimer : 0, burnSeconds);
    c.heatClock = 0;
    c.v.copy(vel);
    c.p.copy(pos);
    this.moving.push(c);
    mesh.visible = true;
    if (c.burnTimer > 0) {
      // Charred coal tint triggers glowing ember seams on plywood shader.
      c.r = 0.24; c.g = 0.065; c.b = 0.025;
      mesh.setColorAt(c.slot, _c.setRGB(c.r, c.g, c.b));
      c.batch.colorDirty = true;
    } else if (tint !== undefined) {
      if (typeof tint === 'number') { c.r = tint; c.g = tint; c.b = tint; }
      else { c.r = tint[0]; c.g = tint[1]; c.b = tint[2]; }
      mesh.setColorAt(c.slot, _c.setRGB(c.r, c.g, c.b));
      c.batch.colorDirty = true;
    } else if (!again) {
      c.r = 1; c.g = 1; c.b = 1;
      mesh.setColorAt(c.slot, _c.setScalar(1));
      c.batch.colorDirty = true;
    }
    this.write(c, 1);
  }

  /** Leaves one fragment hanging or lying at `pos`, until a blast or a kick takes it. */
  hang(mat: DebrisMat, pos: THREE.Vector3, q: THREE.Quaternion, half: THREE.Vector3, tint?: number | readonly [number, number, number]): void {
    this.throw(mat, pos, q, half, _s.set(0, 0, 0), 0, tint);
    this.freeze(this.moving[this.moving.length - 1]!);
  }

  /** Gives a moving piece's body back; it stays where it lies. */
  private freeze(c: Piece): void {
    if (c.body) {
      c.body.translation(c.p);
      c.body.rotation(c.q);
      wetFields.get(this.ctx.physics)?.park(c, c.body.collider(0));
      this.ctx.physics.world.removeRigidBody(c.body);
      c.body = null;
    }
    if (c.burnTimer > 0.5) {
      // Flaming debris landing ignites grass/structures where it settles.
      this.ctx.world?.objects?.fire?.addHeat(c.p, 1.5, 0.55, 'burning_debris');
    }
    c.restedAt = this.time;
    const at = this.moving.indexOf(c);
    if (at >= 0) {
      this.moving[at] = this.moving[this.moving.length - 1]!;
      this.moving.pop();
    }
    if (c.alive && c.restingIndex < 0) {
      c.restingIndex = this.resting.length;
      this.resting.push(c);
    }
    this.write(c, 1);
  }

  private retire(c: Piece): void {
    if (!c.alive) return;
    wetFields.get(this.ctx.physics)?.release(c);
    if (c.body) {
      this.ctx.physics.world.removeRigidBody(c.body);
      c.body = null;
      const at = this.moving.indexOf(c);
      if (at >= 0) {
        this.moving[at] = this.moving[this.moving.length - 1]!;
        this.moving.pop();
      }
    }
    this.removeResting(c);
    c.alive = false;
    c.restedAt = -1;
    c.burnTimer = 0;

    const { mesh, active } = c.batch;
    const free = this.free.get(c.mat)!;
    const slot = c.slot;
    const last = active.pop()!;
    if (last !== c && slot >= 0 && slot < active.length) {
      active[slot] = last;
      last.slot = slot;
      // Copy last's instance matrix & color into the vacated slot.
      const matArr = mesh.instanceMatrix.array as Float32Array;
      matArr.copyWithin(slot * 16, active.length * 16, (active.length + 1) * 16);
      mesh.setColorAt(slot, _c.setRGB(last.r, last.g, last.b));
      this.markDirty(c.batch, slot);
      c.batch.colorDirty = true;
    }
    c.slot = -1;
    free.push(c);
    mesh.count = active.length;
    if (active.length === 0) mesh.visible = false;
  }

  private write(c: Piece, scale: number): void {
    _m.compose(c.p, c.q, _s.set(c.half.x * 2 * scale, c.half.y * 2 * scale, c.half.z * 2 * scale));
    const mesh = c.batch.mesh;
    mesh.setMatrixAt(c.slot, _m);
    this.markDirty(c.batch, c.slot);
  }

  /** Hides pieces, or puts them back, without touching how they move. */
  show(pieces: readonly Piece[], on: boolean): void {
    for (const c of pieces) if (c.alive && c.slot >= 0) this.write(c, on ? 1 : 0);
    if (pieces.length) this.flushDirty();
  }

  update(dt: number): void {
    if (!this.ready || (!this.moving.length && !this.resting.length)) return;
    this.time += dt;
    this.wakes = 0;
    const t = DebrisTuning;
    const fx = this.ctx.fx;
    let burnTrails = 0;
    const MAX_BURN_TRAILS = 16;

    for (let i = this.moving.length - 1; i >= 0; i--) {
      const c = this.moving[i]!;
      const body = c.body!;
      body.translation(c.p);
      body.rotation(c.q);
      const falling = -c.v.y;
      body.linvel(c.v);
      if (falling > 5 && c.v.y > -falling * 0.25 && this.time >= this.nextContact) {
        // A sharp change in velocity marks contact with the actual floor, at any elevation.
        // Limit a shower to one small response per pool per 90 ms.
        this.nextContact = this.time + 0.09;
        if (c.mat === 'steelDark' || c.mat === 'rust') fx?.sparks?.(c.p, UP, 4, 0xffbf76);
        else if (c.mat !== 'glass') fx?.dust?.(c.p, UP, Math.min(0.85, falling * 0.048));
      }
      this.write(c, 1);
      if (c.burnTimer > 0) {
        c.burnTimer = Math.max(0, c.burnTimer - dt);
        if (burnTrails < MAX_BURN_TRAILS) {
          burnTrails++;
          if (Math.random() < 12 * dt) fx?.flameLick?.(c.p, 0.55, Math.min(1, c.burnTimer * 0.4));
          if (Math.random() < 7 * dt) fx?.embers?.(c.p, 1, 0.25);
        }
      }
      if (c.v.lengthSq() < 0.09) c.still += dt;
      else c.still = 0;
      // Fallen off the world, or flying too long: let it go.
      if (c.p.y < -20) this.retire(c);
      else if (c.still > t.settle || this.time - c.born > t.maxFlight) this.freeze(c);
    }
    if (this.floors.lost(this.ctx.world)) this.unrested = this.resting.length;
    // With no body to spare the rest wait their turn: one passed over would stay in the air.
    for (let n = 0; n < LOOKS && this.unrested > 0 && this.moving.length < t.maxBodies - 8; n++) {
      const c = this.resting[--this.unrested];
      if (!c || this.time - c.restedAt >= t.linger) continue;
      _v.copy(c.p).y += 0.1;
      if (!supported(this.ctx.physics, _v, 0.5 + c.half.y)) this.throw(c.mat, c.p, c.q, c.half, _v.setScalar(0), 1, undefined, c);
    }
    for (let i = this.resting.length - 1; i >= 0; i--) {
      const c = this.resting[i]!;
      if (c.burnTimer > 0) {
        c.burnTimer = Math.max(0, c.burnTimer - dt);
        c.heatClock += dt;
        if (c.heatClock >= 0.75) {
          c.heatClock = 0;
          this.ctx.world?.objects?.fire?.addHeat(c.p, 1.3, 0.28, 'burning_debris');
        }
        if (burnTrails < MAX_BURN_TRAILS) {
          burnTrails++;
          if (Math.random() < 6 * dt) fx?.flameLick?.(c.p, 0.45, Math.min(1, c.burnTimer * 0.3));
          else if (Math.random() < 3 * dt) fx?.smokeWisp?.(c.p, 0.6, 0.26);
        }
        if (c.burnTimer === 0) {
          // Cooled to dark charcoal ash (clears coal-seam emissive trigger).
          c.r = 0.14; c.g = 0.13; c.b = 0.13;
          const mesh = c.batch.mesh;
          if (mesh && c.slot >= 0) {
            mesh.setColorAt(c.slot, _c.setRGB(c.r, c.g, c.b));
            c.batch.colorDirty = true;
          }
        }
      }
      const age = this.time - c.restedAt - t.linger;
      if (age <= 0) continue;
      if (age <= dt) wetFields.get(this.ctx.physics)?.release(c);
      if (age >= t.shrink) this.retire(c);
      else this.write(c, 1 - age / t.shrink);
    }
    this.flushDirty();
  }

  /** Bodies in flight now. For checks and the perf readout. */
  get bodies(): number {
    return this.moving.length;
  }

  /** Pieces in the world, moving or still. */
  get pieces(): number {
    return this.moving.length + this.resting.length;
  }

  dispose(): void {
    this.ctx.physics.radialListeners?.delete(this.hear);
    this.ctx.physics.bandListeners?.delete(this.hear);
    this.clear();
    for (const batches of this.batches.values()) for (const { mesh } of batches) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }

  clear(): void {
    this.wakes = 0;
    this.sequence = this.nextContact = 0;
    if (!this.ready) return;
    for (const c of this.all) if (c.alive) this.retire(c);
    this.flushDirty();
  }
}
