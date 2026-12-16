/** Material still caught between the two fitted ends of a limb. The bodies drive
 * the boundary conditions. Only the material responds to the resulting load. */
import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Matrix4, Mesh, Object3D, Vector3 } from 'three';
import { CG, type Ctx, type RayHit } from '../../core/contracts';
import { clamp, mulberry32 } from '../../core/math';
import { GRAVITY } from '../../physics/Physics';
import type { FlyingPiece } from '../partingFilm';
import type { FoldContact } from './separationContact';
import type { SeparationFolds } from './separationFold';
import { LIMB_R } from './limb';
import { LIMB_STUMP_TAG, mountedStump, stumpTear } from './limbs';
import { stumpMaterial, stumpMaterialInfo, type StumpPatch } from './material';

const CAP = 4, BANDS = 3, STEPS = 4, SIDES = 8;
const LEFT = STEPS, RIGHT = STEPS + 1, LAST = STEPS * 2 + 1;
const v = new Vector3(), w = new Vector3(), target = new Vector3(), inverse = new Matrix4();
const uuidRandom = mulberry32(0x392acd54);
const down = new Vector3(0, -1, 0);
const hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };

/** A small patch underneath one end. Never extend cached support across a
 * gap, and never use a ray through the body for a response on the loose end. */
class Support {
  readonly at = new Vector3();
  readonly normal = new Vector3();
  readonly sample = new Vector3();
  checked = false;
  valid = false;

  moved(root: Vector3): void {
    if (root.distanceToSquared(this.sample) > 0.035 ** 2) this.valid = this.checked = false;
  }

  probe(ctx: Ctx, root: Vector3): boolean {
    if (this.checked) return false;
    this.checked = true;
    this.sample.copy(root);
    v.copy(root).y += 0.065;
    this.valid = ctx.physics.raycastInto(v, down, 0.25, CG.World, hit) && hit.normal.y > 0.55;
    if (this.valid) {
      this.at.copy(hit.point);
      this.normal.copy(hit.normal);
    }
    hit.collider = null;
    return true;
  }

  project(p: Vector3, skin: number): boolean {
    if (!this.valid || p.distanceToSquared(this.at) > 0.16 ** 2) return false;
    const d = v.subVectors(p, this.at).dot(this.normal) - skin;
    if (d >= 0) return false;
    p.addScaledVector(this.normal, -d);
    return true;
  }
}

/** Find an actual fibre in the fitted mesh near the requested radial seat.
 * Look only on registration, never while the limbs are moving. */
export function seat(mesh: Mesh, near: Vector3, local: Vector3): void {
  const pos = mesh.geometry.getAttribute('position'), tissue = mesh.geometry.getAttribute('aTis');
  local.copy(near);
  let best = Infinity;
  for (let i = 0; i < pos.count; i++) {
    if (tissue.getX(i) < 0.52) continue;
    const d = v.fromBufferAttribute(pos, i).distanceToSquared(near);
    if (d < best) {
      best = d;
      local.copy(v);
    }
  }
}

class Band {
  readonly from = new Vector3();
  readonly to = new Vector3();
  readonly a = new Vector3();
  readonly b = new Vector3();
  readonly x = Array.from({ length: LAST + 1 }, () => new Vector3());
  readonly velocity = Array.from({ length: LAST + 1 }, () => new Vector3());
  readonly axisA = new Vector3();
  readonly axisB = new Vector3();
  readonly sideA = new Vector3();
  readonly sideB = new Vector3();
  split = 0;
  radius = 0;
  initial = 0;
  rest = 0;
  reach = 0;
  stretch = 1;
  load = 0;
  wear = 0;
  torn = false;
  bearing = false;

  fit(body: Mesh, limb: Mesh, intoLimb: Matrix4, lane: number, size: number, strength: number): void {
    const theta = 0.5 + lane * 2.15 + strength * 1.3;
    target.set(Math.sin(theta) * 0.73 * LIMB_R, 0.022, Math.cos(theta) * 0.73 * LIMB_R);
    seat(body, target, this.from);
    this.a.copy(this.from).applyMatrix4(body.matrixWorld);
    // Opposing axes can already be folded through a large angle at contact.
    target.copy(this.a).applyMatrix4(intoLimb);
    target.y = 0.022;
    seat(limb, target, this.to);
    this.b.copy(this.to).applyMatrix4(limb.matrixWorld);
    this.axisA.set(Math.cos(theta), 0, -Math.sin(theta));
    this.axisB.copy(this.axisA).transformDirection(body.matrixWorld).transformDirection(intoLimb);
    this.split = lane === 0 ? 0.38 : lane === 1 ? 0.63 : 0.47;
    this.radius = size * (lane === 0 ? 0.38 : lane === 1 ? 0.26 : 0.14);
    this.initial = this.a.distanceTo(this.b);
    this.rest = Math.max(this.initial, 0.048 + size * (0.81 + 0.28 * lane));
    this.reach = this.rest + strength * (0.063 + 0.091 * lane + size * 0.86);
    this.stretch = 1;
    this.load = this.wear = 0;
    this.torn = this.bearing = false;
    for (let i = 0; i <= LAST; i++) {
      const u = i <= LEFT ? this.split * i / STEPS : 1 - (1 - this.split) * (LAST - i) / STEPS;
      this.x[i]!.lerpVectors(this.a, this.b, u);
      this.velocity[i]!.setScalar(0);
    }
  }

  /** Two chains share a tip until their joint yields. Repeated excursions
   * beyond the elastic range cost work. Resting at constant length does not. */
  step(dt: number, fraction: number, floorA: Support, floorB: Support, contact?: FoldContact): void {
    const x = this.x, velocity = this.velocity;
    x[0]!.lerp(this.a, fraction);
    x[LAST]!.lerp(this.b, fraction);
    let gap = x[0]!.distanceTo(x[LAST]!);
    if (!this.torn) {
      if (contact && this.bearing) {
        // A support between the faces can pull the short strands taut
        // before their straight-line chord would have reached the limit.
        const route = x[0]!.distanceTo(x[LEFT]!) + x[RIGHT]!.distanceTo(x[LAST]!);
        gap = Math.max(gap, route);
      }
      const load = Math.max(0, (gap - this.rest) / (this.reach - this.rest));
      this.wear += 0.24 * Math.max(0, load - Math.max(0.4, this.load));
      this.load = load;
      this.stretch = Math.max(1, Math.min(gap, this.reach) / this.rest);
      this.torn = load + this.wear >= 1;
    } else {
      // Recover stored extension quickly, leaving a pendulous strip on each
      // root. Momentum survives both the break and subsequent root motion.
      this.stretch = 1 + (this.stretch - 1) * Math.exp(-dt * 30);
    }
    this.bearing = false;
    const drag = Math.exp(-dt * 7);
    for (let i = 1; i < LAST; i++) {
      const p = x[i]!, vel = velocity[i]!;
      v.copy(p);
      vel.y += GRAVITY * dt;
      p.addScaledVector(vel, dt * drag);
      vel.copy(v); // hold the old point until projection finishes
    }
    // Endpoints have infinite mass. Alternate the sweep so neither half
    // inherits the other's projection error on a quick change of direction.
    const length = this.rest * this.stretch / STEPS;
    for (let pass = 0; pass < 5; pass++) {
      for (let j = 1; j <= LAST; j++) {
        const i = pass % 2 ? LAST + 1 - j : j;
        if (i === RIGHT) continue;
        const l = x[i - 1]!, r = x[i]!;
        const d = v.subVectors(r, l).length();
        if (d < 1e-7) continue;
        const span = length * (i <= LEFT ? this.split : 1 - this.split);
        const correction = (d - span) / d * (i === 1 || i === LAST ? 1 : 0.5);
        if (i !== 1) l.addScaledVector(v, correction);
        if (i !== LAST) r.addScaledVector(v, -correction);
      }
      if (contact && (pass === 2 || pass === 4)) {
        for (let i = 1; i <= LAST; i++) {
          if (i !== RIGHT && contact.edge(x[i - 1]!, x[i]!, this.radius * 0.46, i === 1, i === LAST)) this.bearing = true;
        }
        for (let i = 1; i < LAST; i++) if (contact.project(x[i]!, velocity[i]!, this.radius * 0.51)) this.bearing = true;
      }
      if (!this.torn) x[RIGHT]!.copy(x[LEFT]!.lerp(x[RIGHT]!, 0.5));
    }
    for (let i = 1; i < LAST; i++) {
      const vel = velocity[i]!;
      const grounded = this.torn && (i <= LEFT ? floorA : floorB).project(x[i]!, this.radius * 0.42);
      vel.subVectors(x[i]!, vel).multiplyScalar(1 / dt).clampLength(0, 12);
      if (grounded) vel.multiplyScalar(0.58);
    }
  }
}

const appearance = (mesh: Mesh) => Array.isArray(mesh.material) ? undefined : stumpMaterialInfo(mesh.material);

export function visible(mesh: Object3D, scene: Object3D): boolean {
  if (!mesh.parent || (mesh instanceof Mesh && appearance(mesh)?.charred)) return false;
  for (let node: Object3D | null = mesh; node; node = node.parent) {
    if (!node.visible) return false;
    if (node === scene) return true;
  }
  return false;
}

export function under(mesh: Object3D | null, root: Object3D): boolean {
  for (let node = mesh; node; node = node.parent) if (node === root) return true;
  return false;
}

class Link {
  body: Mesh | null = null;
  limb: Mesh | null = null;
  piece: FlyingPiece | null = null;
  generation = 0;
  readonly bands = Array.from({ length: BANDS }, () => new Band());
  readonly jointA = new Vector3();
  readonly jointB = new Vector3();
  readonly floorA = new Support();
  readonly floorB = new Support();
  start = 0;
  sample = 0;
  open = false;
  separated = false;
  still = 0;
  slot = -1;
  sides = 0;

  get live(): boolean { return !!(this.body || this.limb || this.piece); }
  get asleep(): boolean { return this.still > 1.6; }

  finish(): void {
    this.body = this.limb = this.piece = null;
  }

  fit(body: Mesh, limb: Mesh, at: Vector3, now: number): void {
    this.body = body;
    this.limb = limb;
    this.piece = null;
    this.start = this.sample = now;
    this.open = this.separated = false;
    this.floorA.valid = this.floorB.valid = this.floorA.checked = this.floorB.checked = false;
    this.sides = this.still = 0;
    this.slot = -1;
    body.updateWorldMatrix(true, false);
    limb.updateWorldMatrix(true, false);
    this.jointA.copy(at).applyMatrix4(inverse.copy(body.matrixWorld).invert());
    this.jointB.copy(at).applyMatrix4(inverse.copy(limb.matrixWorld).invert());
    const size = clamp(Math.abs(body.scale.y) * LIMB_R, 0.035, 0.11);
    const tear = stumpTear(body);
    const strength = tear === 'pull' ? 1.16 : tear === 'shred' ? 0.76 : tear === 'flap' ? 1.04 : 0.91;
    for (let i = 0; i < BANDS; i++) this.bands[i]!.fit(body, limb, inverse, i, size, strength);
  }

  fragment(piece: FlyingPiece): void {
    const limb = this.limb!;
    limb.updateWorldMatrix(true, false);
    inverse.makeRotationFromQuaternion(piece.q).setPosition(piece.p).invert().multiply(limb.matrixWorld);
    this.jointB.applyMatrix4(inverse);
    for (const band of this.bands) {
      band.to.applyMatrix4(inverse);
      band.axisB.transformDirection(inverse);
    }
    this.limb = null;
    this.piece = piece;
    this.generation = piece.generation;
  }

  advance(now: number, camera: Vector3, scene: Object3D, contact?: FoldContact): boolean {
    if (this.body && !visible(this.body, scene)) this.body = null;
    if (this.limb && !visible(this.limb, scene)) this.limb = null;
    if (this.piece && (this.piece.generation !== this.generation || !this.piece.alive || this.piece.dry)) this.piece = null;
    const dt = now - this.sample;
    if (!this.live || dt < 0 || (!this.open && (!this.body || !(this.limb || this.piece)))) {
      this.finish();
      return false;
    }
    this.body?.updateWorldMatrix(true, false);
    this.limb?.updateWorldMatrix(true, false);
    let ma = this.body?.matrixWorld;
    let mb = this.piece ? inverse.makeRotationFromQuaternion(this.piece.q).setPosition(this.piece.p) : this.limb?.matrixWorld;
    if (ma) v.copy(this.jointA).applyMatrix4(ma);
    if (mb) w.copy(this.jointB).applyMatrix4(mb);
    const farA = !ma || v.distanceToSquared(camera) > 49;
    const farB = !mb || w.distanceToSquared(camera) > 49;
    if (farA && farB) {
      this.finish();
      return false;
    }
    if (this.separated && farA) { ma = undefined; this.body = null; }
    if (this.separated && farB) { mb = undefined; this.limb = this.piece = null; }
    let opening = ma && mb ? v.distanceTo(w) : 0;
    const sides = (ma ? 1 : 0) + (mb ? 2 : 0);
    let motion = 0;
    for (const band of this.bands) {
      if (ma) band.a.copy(band.from).applyMatrix4(ma);
      if (mb) band.b.copy(band.to).applyMatrix4(mb);
      // A turn about the joint can open one side before the centres part.
      if (!this.open) opening = Math.max(opening, band.a.distanceTo(band.b) - band.initial);
      motion = Math.max(motion, band.a.distanceToSquared(band.x[0]!), band.b.distanceToSquared(band.x[LAST]!));
    }
    if (!this.open && opening < 0.012) {
      if (now - this.start > 0.39) this.finish();
      return false;
    }
    this.open = true;
    if (!(motion <= 1.35 ** 2)) { this.finish(); return false; }
    this.still = !contact?.moving && this.sides === sides && motion < 1e-10 ? this.still + dt : 0;
    this.sides = sides;
    this.sample = now;
    if (this.asleep) return true;
    if (contact?.moving) {
      this.floorA.valid = this.floorA.checked = false;
      this.floorB.valid = this.floorB.checked = false;
    }
    this.floorA.moved(this.bands[0]!.a);
    this.floorB.moved(this.bands[0]!.b);
    const steps = Math.min(12, Math.ceil(dt * 120 - 1e-8));
    this.separated = true;
    for (const band of this.bands) {
      if (ma) band.sideA.copy(band.axisA).transformDirection(ma);
      if (mb) band.sideB.copy(band.axisB).transformDirection(mb);
      if (!ma || !mb) band.torn = true;
      for (let k = steps; k > 0; k--) band.step(Math.min(0.1, dt) / steps, 1 / k, this.floorA, this.floorB, contact);
      this.separated &&= band.torn;
    }
    return true;
  }
}

const VERTS = BANDS * (LAST + 1) * SIDES, INDICES = BANDS * STEPS * 2 * SIDES * 6;
const tangent = new Vector3(), side = new Vector3(), depth = new Vector3(), offset = new Vector3();
const cs = Array.from({ length: SIDES }, (_, i) => Math.cos(i * Math.PI * 2 / SIDES));
const sn = Array.from({ length: SIDES }, (_, i) => Math.sin(i * Math.PI * 2 / SIDES));

/** The shader reads its grain from undeformed coordinates, so highlights
 * move over the fibres while the fibres stay with the stretching material. */
function createBatch(patch?: StumpPatch): Mesh {
  // Three's UUIDs use the global stream. Isolate the synchronous construction
  // on first draw, exactly as for viewmodel residue. Add to the scene later.
  const previous = Math.random;
  let mesh: Mesh;
  try {
    Math.random = uuidRandom;
    mesh = new Mesh(new BufferGeometry(), stumpMaterial({ neck: 0xffffff, head: 0xffffff, limb: true, rest: true }, patch));
  } finally { Math.random = previous; }
  const g = mesh.geometry;
  const attr = (name: string, width: number) => {
    const a = new BufferAttribute(new Float32Array(CAP * VERTS * width), width);
    g.setAttribute(name, a);
    return a;
  };
  attr('position', 3).setUsage(DynamicDrawUsage);
  attr('normal', 3).setUsage(DynamicDrawUsage);
  const rest = attr('aRest', 3), coat = attr('aCoat', 4), tissue = attr('aTis', 4), color = attr('color', 3);
  const indices: number[] = [];
  for (let b = 0; b < CAP * BANDS; b++) {
    const lane = b % BANDS;
    for (let i = 0; i <= LAST; i++) {
      const root = Math.min(i, LAST - i) / STEPS;
      const base = (b * (LAST + 1) + i) * SIDES;
      for (let j = 0; j < SIDES; j++) {
        const k = base + j;
        const ridge = j === 2 || j === 6;
        const shine = ridge ? 1 : 0.52;
        const pale = lane === 2 ? 0.62 : lane === 1 && ridge ? 0.23 : 0.035;
        const light = (0.52 + root * 0.48) * (0.68 + 0.32 * shine);
        color.setXYZ(k, (0.42 + pale * 0.44) * light, (0.012 + pale * 0.39) * light, (0.017 + pale * 0.26) * light);
        rest.setXYZ(k, cs[j]! * 0.021 + lane * 0.08, (i <= LEFT ? i : i - 1) * 0.017, sn[j]! * 0.013);
        tissue.setXYZW(k, lane === 2 ? 0.46 : 0.93, 0, 0, 0);
        coat.setXYZW(k, 0.6 + 0.24 * shine, 0, 0, 0.32 * (1 - root));
        if (i === LEFT || i === LAST) continue; // the seam is never stitched by triangles
        const n = base + (j + 1) % SIDES;
        indices.push(k, n, k + SIDES, n, n + SIDES, k + SIDES);
      }
    }
  }
  g.setIndex(indices);
  mesh.name = 'stump:separation';
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  return mesh;
}

/** Parallel-transport one elliptical section along the solved centreline.
 * The unbroken tips share a tangent and ring. On release their narrow torn
 * edges unfold to different lengths, with a ridge on the exposed underside. */
function writeBand(mesh: Mesh, base: number, lane: number, band: Band, body: boolean, loose: boolean): void {
  const pos = mesh.geometry.getAttribute('position'), normal = mesh.geometry.getAttribute('normal');
  const x = band.x, flat = lane === 0 ? 0.37 : lane === 1 ? 0.56 : 0.81;
  const thinning = 1 - 1 / Math.sqrt(band.stretch);
  side.copy(band.sideA);
  for (let row = 0; row <= LAST; row++) {
    // Once the joint opens each strip takes its twist from its own owner.
    const i = band.torn && row >= RIGHT ? LAST - (row - RIGHT) : row;
    if (band.torn && i === LAST) side.copy(band.sideB);
    // Render the exact root even on a same-tick pose write. Simulation
    // changes velocity and strain only when the game clock advances.
    const p = i === 0 ? band.a : i === LAST ? band.b : x[i]!;
    const first = i <= LEFT, s = Math.min(i, LAST - i) / STEPS;
    const tip = i === LEFT || i === RIGHT;
    const live = first ? body : loose;
    const start = tip ? (band.torn && !first ? RIGHT : LEFT - 1) : Math.max(0, i - 1);
    const end = tip ? (band.torn && first ? LEFT : RIGHT + 1) : Math.min(LAST, i + 1);
    tangent.subVectors(x[end]!, x[start]!).normalize();
    if (tangent.lengthSq() < 0.5) tangent.set(0, 1, 0);
    depth.crossVectors(tangent, side);
    if (depth.lengthSq() < 1e-5) {
      if (Math.abs(tangent.y) > 0.8) side.set(1, 0, 0);
      else side.set(0, 1, 0);
      depth.crossVectors(tangent, side);
    }
    depth.normalize();
    side.crossVectors(depth, tangent);
    const neck = band.torn ? 0.94 : 0.31 + 0.52 * clamp(band.load + band.wear);
    const radius = live ? band.radius * (1 - thinning * s) * (1 - neck * s * s) : 0;
    for (let j = 0; j < SIDES; j++) {
      const c = cs[j]!, d = sn[j]!, k = base + i * SIDES + j;
      const r = radius * (j % 2 ? 0.86 : 1);
      const tooth = tip && band.torn && live ? (first ? 1 : -1) * band.radius * (j % 3 - 1) * 0.39 : 0;
      offset.copy(p).addScaledVector(side, c * r).addScaledVector(depth, d * r * flat).addScaledVector(tangent, tooth);
      pos.setXYZ(k, offset.x, offset.y, offset.z);
      offset.copy(side).multiplyScalar(c * flat).addScaledVector(depth, d).normalize();
      normal.setXYZ(k, offset.x, offset.y, offset.z);
    }
  }
}

/** A bounded extension of PartingFilm. A surviving strip can outlast its wet
 * thread and respond to a later movement until its owner goes or is culled. */
export class LimbSeparation {
  private readonly links = Array.from({ length: CAP }, () => new Link());
  private batch?: Mesh;
  private patch?: StumpPatch;
  private probe = 0;
  private lastProbe = -Infinity;

  constructor(private readonly ctx: Ctx) {}

  join(fixed: Object3D, free: Object3D, at: Vector3, now: number): void {
    const limb = mountedStump(free, 'limb');
    if (!limb) return;
    const body = mountedStump(fixed, 'body', limb.userData[LIMB_STUMP_TAG]);
    const scene = this.ctx.render.scene;
    if (!body || !visible(body, scene) || !visible(limb, scene) || stumpTear(body) !== stumpTear(limb)) return;
    let slot: Link | undefined;
    for (const link of this.links) {
      if (link.body === body || link.limb === limb) return;
      if (!slot || !link.live) slot = link;
      else if (slot.live && (link.separated === slot.separated ? link.start < slot.start : link.separated)) slot = link;
    }
    if (!slot || (slot.live && !slot.separated && now - slot.start <= 0.39)) return;
    this.patch ??= appearance(body)?.patch;
    slot.fit(body, limb, at, now);
  }

  fragment(old: Object3D, piece: FlyingPiece): void {
    for (const link of this.links) if (link.limb?.parent === old) link.fragment(piece);
  }

  forget(root: Object3D): void {
    for (const link of this.links) {
      if (under(link.body, root)) link.body = null;
      if (under(link.limb, root)) link.limb = null;
    }
  }

  clear(): void {
    for (const link of this.links) link.finish();
    this.probe = 0;
    this.lastProbe = -Infinity;
    if (this.batch) {
      this.batch.removeFromParent();
      this.batch.geometry.dispose();
      this.batch = undefined;
    }
  }

  /** One short query shared by all eight ends, only after separation. */
  private support(now: number): void {
    if (this.lastProbe === now || !this.ctx.physics?.raycastInto) return;
    for (let i = 0; i < CAP * 2; i++) {
      const index = (this.probe + i) % (CAP * 2);
      const link = this.links[index >> 1]!;
      if (!link.live || !link.separated || link.asleep) continue;
      const band = link.bands[0]!;
      const tested = index % 2 ? (link.limb || link.piece) && link.floorB.probe(this.ctx, band.b)
        : link.body && link.floorA.probe(this.ctx, band.a);
      if (!tested) continue;
      this.probe = index + 1;
      this.lastProbe = now;
      return;
    }
  }

  draw(now: number, folds?: SeparationFolds): void {
    const frame = this.ctx.render;
    const reduced = frame?.qualityLevel === 0 || frame?.dynamicResolution?.starved;
    let count = 0;
    let dirty = false;
    for (const link of this.links) {
      if (!link.live) continue;
      if (reduced) { link.finish(); continue; }
      if (!link.advance(now, frame.camera.position, frame.scene, folds?.support(link.body))) continue;
      if (!this.batch) {
        this.batch = createBatch(this.patch);
        frame.scene.add(this.batch);
      }
      if (link.asleep && link.slot === count) { count++; continue; }
      link.slot = count;
      dirty = true;
      for (let lane = 0; lane < BANDS; lane++) {
        writeBand(this.batch, count * VERTS + lane * (LAST + 1) * SIDES, lane, link.bands[lane]!, !!link.body, !!(link.limb || link.piece));
      }
      count++;
    }
    if (!this.batch) return;
    this.batch.visible = count > 0;
    const g = this.batch.geometry;
    g.setDrawRange(0, count * INDICES);
    if (dirty) {
      g.getAttribute('position').needsUpdate = true;
      g.getAttribute('normal').needsUpdate = true;
      this.support(now);
    }
  }
}
