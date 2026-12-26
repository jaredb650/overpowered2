import { BufferAttribute, BufferGeometry, Color, Mesh, Quaternion, Vector3, type Material } from 'three';
import { finishPieces, plateLoad } from '../characters/plateStress';
import type { Ctx } from '../core/contracts';
import { clamp, mulberry32 } from '../core/math';

const LIMIT = 8;
const orientation = new Quaternion();
const uuid = mulberry32(0x14c8a8d9);
const a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3();
const u = new Vector3(), v = new Vector3(), normal = new Vector3(), center = new Vector3();
const edge = new Color(0x78838c), steel = new Color(0x404e57), core = new Color(0x242931), seam = new Color(0x0a0c11);

/** Each stamped quad has a diagonal from a to c. Keep the two crossings
 * on it so both sides of the fracture follow the actual dent. */
const outline = [
  [0.18, 0.18], [0.41, 0.11], [0.56, 0.025], [0.61, 0.14], [0.8, 0.08], [0.96, 0.33], [0.87, 0.46],
  [0.94, 0.61], [0.78, 0.78], [0.31, 0.94], [0.15, 0.8], [0.21, 0.68], [0.025, 0.59], [0.078, 0.35],
];
const ring = () => outline.map(() => new Vector3());
const footprint = ring(), rim = ring(), top = ring(), back = ring();

/** A slot owns two tiny flat-shaded meshes. Borrow the existing dry
 * finish even if the owner later borrows a blood map. Never add a hit. */
function piece(material: Material | Material[], triangles: number): Mesh {
  const saved = Math.random;
  let mesh: Mesh;
  try {
    Math.random = uuid; // Only Three's two UUIDs. No callbacks inside this scope.
    mesh = new Mesh(new BufferGeometry(), material);
  } finally { Math.random = saved; }
  mesh.raycast = () => {};
  finishPieces.add(mesh);
  const count = outline.length * triangles * 3;
  for (const key of ['position', 'color', 'normal', 'uv']) {
    const width = key === 'uv' ? 2 : 3;
    mesh.geometry.setAttribute(key, new BufferAttribute(new Float32Array(count * width), width));
  }
  return mesh;
}

function face(g: BufferGeometry, i: number, p: Vector3, q: Vector3, r: Vector3, tint: Color): void {
  const { position, color, normal } = g.attributes;
  position.setXYZ(i, p.x, p.y, p.z);
  position.setXYZ(i + 1, q.x, q.y, q.z);
  position.setXYZ(i + 2, r.x, r.y, r.z);
  u.subVectors(q, p).cross(v.subVectors(r, p)).normalize();
  for (let k = i; k < i + 3; k++) {
    normal.setXYZ(k, u.x, u.y, u.z);
    color.setXYZ(k, tint.r, tint.g, tint.b);
  }
}

function upload(g: BufferGeometry) {
  for (const attr of [g.attributes.position, g.attributes.color, g.attributes.normal]) attr.needsUpdate = true;
  g.computeBoundingSphere();
}

/** Read just the pressed faces. Exclude the rolled edges, tiny fasteners,
 * and back-facing facets. Favour broad, exposed, loaded cells. */
function read(g: BufferGeometry, i: number): number {
  const { position, uv } = g.attributes, index = g.index!;
  const ia = index.getX(i), ib = index.getX(i + 1), ic = index.getX(i + 2), id = index.getX(i + 5);
  const load = (plateLoad(uv.getY(ia)) + plateLoad(uv.getY(ib))
    + plateLoad(uv.getY(ic)) + plateLoad(uv.getY(id))) * 0.25;
  if (load < 0.19 || uv.getX(ia) || uv.getX(ib) || uv.getX(ic) || uv.getX(id)) return 0;
  a.fromBufferAttribute(position, ia);
  b.fromBufferAttribute(position, ib);
  c.fromBufferAttribute(position, ic);
  d.fromBufferAttribute(position, id);
  normal.crossVectors(u.subVectors(c, a), v.subVectors(d, b)).normalize();
  center.lerpVectors(a, c, 0.5);
  return load;
}

function choose(g: BufferGeometry, at: Vector3, axis: Vector3): number {
  let score = -Infinity, found = -1;
  const index = g.index!;
  for (let i = 0, end = Math.min(index.count, 6144); i + 5 < end; i += 6) {
    if (index.getX(i) !== index.getX(i + 3) || index.getX(i + 2) !== index.getX(i + 4)) continue;
    const load = read(g, i);
    if (!load || normal.dot(axis) < 0.32) continue;
    const width = a.distanceTo(b), height = a.distanceTo(d);
    if (Math.min(width, height) < 0.012 || Math.max(width, height) > 0.082) continue;
    const distance = center.distanceToSquared(at);
    if (distance > 0.077 ** 2) continue;
    const exposure = u.subVectors(center, at).dot(axis);
    const value = load + 9 * exposure - distance * 94 + 0.16 * normal.dot(axis) + 4 * Math.min(width, height);
    if (value > score) { score = value; found = i; }
  }
  return found;
}

class Flake {
  readonly bed: Mesh;
  readonly cap: Mesh;
  readonly tint = new Color();
  private readonly profile = new Float32Array(outline.length);
  private readonly size = new Vector3();
  readonly axis = new Vector3();
  readonly pivot = new Vector3();
  readonly origin = new Vector3();
  readonly outward = new Vector3();
  readonly velocity = new Vector3();
  quad = -1;
  load = 0;
  age = 0;
  loose = false;
  moving = false;

  constructor(material: Material | Material[]) {
    this.bed = piece(material, 3);
    this.cap = piece(material, 4);
    this.bed.name = 'plate-primer';
    this.cap.name = 'plate-flake';
  }

  seat(owner: Mesh, quad: number, paint: Float32Array, material: Material | Material[]) {
    this.quad = quad;
    this.loose = false;
    this.load = 0;
    const index = owner.geometry.index!, uv = owner.geometry.attributes.uv;
    this.tint.fromArray(paint, index.getX(quad) * 3);
    this.bed.material = this.cap.material = material;
    // Let go on the more strained side of the stamping. Freeze the
    // boundary now, before further contacts change the load distribution.
    const below = plateLoad(uv.getY(index.getX(quad))) + plateLoad(uv.getY(index.getX(quad + 1)));
    const above = plateLoad(uv.getY(index.getX(quad + 2))) + plateLoad(uv.getY(index.getX(quad + 5)));
    const direction = below < above ? -1 : 1;
    const grain = mulberry32(quad * 17 + Math.round(128 * (below + above)));
    for (let i = 0; i < outline.length; i++) {
      this.profile[i] = direction * (i === 8 || i === 9 ? 1 : 0.79 + grain() * 0.21);
    }
    delete this.cap.userData.detachedFrame;
    owner.add(this.bed, this.cap);
    this.cap.scale.setScalar(1);
  }

  /** Refit only on a dent. The steel rim and the lid share the same cut.
   * The narrow ground between them stays put after the coating pops off. */
  fit(load: number) {
    for (let i = 0; i < outline.length; i++) {
      const x = 0.5 + (outline[i][0] - 0.5) * this.profile[i];
      const y = 0.5 + (outline[i][1] - 0.5) * this.profile[i];
      const p = footprint[i].copy(a).multiplyScalar(1 - Math.max(x, y))
        .addScaledVector(c, Math.min(x, y)).addScaledVector(x > y ? b : d, Math.abs(x - y));
      p.addScaledVector(normal, 0.0009);
      rim[i].lerpVectors(p, center, i % 3 ? 0.086 : 0.14).addScaledVector(normal, 0.0005);
      back[i].lerpVectors(p, center, 0.055).addScaledVector(normal, 0.001);
      top[i].lerpVectors(p, center, 0.105).addScaledVector(normal, 0.0032);
    }
    const base = this.bed.geometry;
    center.addScaledVector(normal, 0.0007);
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length, k = i * 9;
      face(base, k, center, rim[i], rim[j], i === 2 || i === 3 ? core : seam);
      face(base, k + 3, footprint[i], footprint[j], rim[j], i % 3 ? steel : edge);
      face(base, k + 6, footprint[i], rim[j], rim[i], i % 3 ? core : steel);
    }
    upload(base);
    if (this.loose) return;
    this.pivot.copy(back[8]);
    this.axis.subVectors(back[9], back[8]).normalize();
    this.outward.copy(normal);
    this.origin.copy(center).addScaledVector(normal, 0.0022);
    const lid = this.cap.geometry;
    for (let i = 0; i < outline.length; i++) {
      top[i].sub(this.origin);
      back[i].sub(this.origin);
    }
    a.copy(normal).multiplyScalar(0.0012);
    b.copy(normal).multiplyScalar(-0.001);
    for (let i = 0; i < outline.length; i++) {
      const j = (i + 1) % outline.length, k = i * 12;
      face(lid, k, a, top[i], top[j], this.tint);
      face(lid, k + 3, b, back[j], back[i], core);
      face(lid, k + 6, top[i], back[i], back[j], i % 3 ? core : steel);
      face(lid, k + 9, top[i], back[j], top[j], i % 3 ? steel : edge);
    }
    upload(lid);
    if (load > this.load + 0.045) { this.age = 0; this.moving = true; }
    this.load = load;
    this.lift();
  }

  private lift() {
    const k = Math.min(1, this.age / 0.16);
    const response = 1 - 0.67 * Math.cos(k * 6.2) * (1 - k) ** 3;
    this.cap.quaternion.setFromAxisAngle(this.axis, (0.21 + 0.56 * Math.min(1, this.load)) * response);
    this.cap.position.subVectors(this.origin, this.pivot).applyQuaternion(this.cap.quaternion).add(this.pivot);
    this.moving = k < 1;
  }

  detach(ctx: Ctx) {
    if (this.loose) return;
    const owner = this.cap.parent!;
    this.cap.userData.detachedFrame = ctx.time?.frame;
    ctx.render.scene.attach(this.cap);
    this.size.copy(this.cap.scale);
    this.velocity.copy(this.outward).multiplyScalar(1.18 + 0.43 * this.load);
    this.velocity.addScaledVector(u.subVectors(this.origin, this.pivot).normalize(), 0.94);
    this.velocity.applyQuaternion(owner.getWorldQuaternion(orientation));
    this.velocity.y += 0.75;
    this.loose = this.moving = true;
    this.age = 0;
  }

  step(dt: number) {
    this.age += dt;
    if (!this.loose) return this.lift();
    if (this.age >= 0.36) {
      this.cap.removeFromParent();
      this.moving = false;
      return;
    }
    this.cap.position.addScaledVector(this.velocity, dt);
    this.cap.position.y -= 8 * dt * dt;
    this.velocity.y -= 16 * dt;
    this.cap.rotateOnAxis(this.axis, (19 + this.load * 5) * dt);
    this.cap.scale.copy(this.size).multiplyScalar(clamp((0.36 - this.age) / 0.075));
  }
}

/** Cosmetic only. No claim on an intact/shattered plate slot or world
 * collision. Up to eight nearby damaged panels share this pool. */
export class PlateFlakes {
  private readonly slots: Flake[] = [];
  private active = false;
  constructor(private readonly ctx: Ctx) {}

  strike(mesh: Mesh, point: Vector3, axis: Vector3, paint: Float32Array, material: Material | Material[]) {
    let slot = this.slots.find(s => s.bed.parent === mesh);
    if (!slot) {
      const r = this.ctx.render;
      if (!mesh.parent || !mesh.visible || !mesh.geometry.index || !r?.camera || !r.scene?.attach || r.qualityLevel === 0 ||
          r.dynamicResolution?.starved || mesh.getWorldPosition(u).distanceToSquared(r.camera.position) > 11 ** 2) return;
      const quad = choose(mesh.geometry, point, axis);
      if (quad < 0) return;
      slot = this.slots.find(s => !s.bed.parent && !s.moving);
      if (!slot) {
        if (this.slots.length < LIMIT) slot = new Flake(material);
        else {
          slot = this.slots.find(s => !s.moving);
          if (!slot) return;
          slot.cap.removeFromParent();
          slot.bed.removeFromParent();
          this.slots.splice(this.slots.indexOf(slot), 1);
        }
        this.slots.push(slot);
      }
      slot.seat(mesh, quad, paint, material);
    }
    const load = read(mesh.geometry, slot.quad);
    if (!load) return;
    // A distant dent cannot unseat this flake. Local plate deformation
    // can still change the supporting triangles even after stress saturates.
    if (slot.load && load >= 0.84 && load > slot.load + 0.045) slot.detach(this.ctx);
    slot.fit(load);
    this.active ||= slot.moving;
  }

  loosen(mesh: Mesh) {
    const slot = this.slots.find(s => s.bed.parent === mesh);
    if (!slot || slot.loose) return;
    slot.detach(this.ctx);
    this.active = true;
  }

  forget(mesh: Mesh) {
    const slot = this.slots.find(s => s.bed.parent === mesh);
    if (!slot) return;
    slot.bed.removeFromParent();
    if (!slot.loose) {
      slot.cap.removeFromParent();
      slot.moving = false;
    }
  }

  update(dt: number) {
    if (!this.active || !(dt > 0)) return;
    this.active = false;
    for (const slot of this.slots) {
      if (slot.moving) slot.step(dt);
      this.active ||= slot.moving;
    }
  }

  clear() {
    this.active = false;
    for (const slot of this.slots) {
      slot.cap.removeFromParent();
      slot.bed.removeFromParent();
      slot.moving = false;
    }
  }
}
