import { BufferGeometry, Float32BufferAttribute, Mesh, Quaternion, Uint8BufferAttribute, Vector3 as V,
  type Material, type Matrix4 } from 'three';
import type { FittedStrips, Strip } from '../characters/anatomy/fractureStrip';
import { mulberry32 } from '../core/math';
import type { StripContact } from './stripContact';
import type { ContactPlane } from './peelMotion';

const ids = mulberry32(0xf173a99);
const H = 1 / 120, EPS = 0.00045;
const lever = new V(), speed = new V(), offset = new V(), impulse = new V(), axis = new V();
const rotation = new Quaternion();

// Reuse the joined shell's twelve side triangles and close both sockets.
const faces = [2, 1, 0, 6, 7, 8];
for (let i = 0; i < 3; i++) {
  const j = (i + 1) % 3;
  faces.push(i, j, i + 3, j, j + 3, i + 3, i + 3, j + 3, i + 6, j + 3, j + 6, i + 6);
}

/** A nine-point rigid fragment of the original surface. It is small
 * enough for the existing strip probes. No colliders enter the world. */
export class Splinter {
  readonly mesh: Mesh;
  readonly centre = new V();
  readonly side = new V();
  readonly velocity = new V();
  readonly spin = new V();
  readonly corners: V[];
  readonly rigid = true;
  readonly held = 0;
  readonly leaf = { centre: this.centre, point: new V(), last: new V(), off: 0, contact: 0 };
  readonly leaves = [this.leaf] as const;
  readonly radius: number;
  readonly width: number;
  readonly length: number;
  private readonly gyration2: number;
  private remainder = 0;
  age = 0;
  rest = 0;

  constructor(source: FittedStrips, strip: Strip, pose: Matrix4, material: Material, force: number,
              sweep: V, dry: number, burn: number) {
    const { position, aFibre } = source.geometry.attributes;
    this.corners = strip.ids.map(i => new V().fromBufferAttribute(position!, i).applyMatrix4(pose));
    for (const p of this.corners) this.centre.add(p);
    this.centre.multiplyScalar(1 / 9);
    this.leaf.last.copy(this.centre);
    let sum = 0, radius2 = 0;
    for (const p of this.corners) {
      const d = p.sub(this.centre).lengthSq();
      sum += d;
      radius2 = Math.max(radius2, d);
    }
    this.radius = Math.sqrt(radius2);
    this.gyration2 = Math.max(0.000005, sum / 9);
    const p = this.corners;
    this.width = Math.max(p[1]!.distanceTo(p[2]!), p[7]!.distanceTo(p[8]!), p[0]!.distanceTo(p[1]!));
    this.length = this.side.subVectors(p[6]!, p[0]!).length();
    this.side.normalize();
    // A glancing pass adds tangential speed. The fragment first leaves
    // through the opening, using the struck surface's measured normal.
    const c = strip.cell;
    const normal = offset.set(-c.nx, -c.ny, -c.nz).transformDirection(pose);
    const tangential = speed.copy(sweep).normalize().projectOnPlane(normal);
    this.velocity.copy(normal).multiplyScalar(0.72 + 0.52 * force).addScaledVector(tangential, 0.64);
    // Two shafts can share the rig joint. Spread them by their actual
    // displacement from the path through the opening.
    const miss = lever.set(c.cx, c.cy, c.cz).applyMatrix4(pose).sub(this.centre).projectOnPlane(normal);
    this.velocity.addScaledVector(miss.clampLength(0, 0.04), -8);
    this.velocity.y += 0.21 + 0.31 * force;
    this.spin.crossVectors(this.side, normal).multiplyScalar(12 + 13 * force).addScaledVector(this.side, 9);
    const prev = Math.random;
    try {
      Math.random = ids;
      this.mesh = new Mesh(new BufferGeometry(), material);
    } finally { Math.random = prev; }
    this.mesh.name = 'fracture-strip';
    this.mesh.receiveShadow = true;
    this.mesh.position.copy(this.centre);
    // Split each face into a small lattice. Shared edges sample the
    // same relief and each of the nine original points remains exact.
    const steps = 4, count = faces.length / 3 * (steps + 1) * (steps + 2) / 2;
    const xyz = new Float32BufferAttribute(new Float32Array(3 * count), 3);
    const tint = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const mat = new Uint8BufferAttribute(new Uint8Array(4 * count), 4, true);
    const gain = Math.max(0.15, 1 - 0.82 * burn);
    const wet = (1 - dry) * (1 - burn);
    const indices: number[] = [];
    let vertex = 0;
    const phase = c.cx * 171 + c.cy * 131 + c.cz * 103;
    for (let face = 0; face < faces.length; face += 3) {
      const a = faces[face]!, b = faces[face + 1]!, d = faces[face + 2]!;
      const ia = strip.ids[a]!, ib = strip.ids[b]!, id = strip.ids[d]!;
      for (let row = 0; row <= steps; row++) {
        const edge = steps - row;
        for (let col = 0; col <= edge; col++, vertex++) {
          const u = col / steps, v = row / steps, w = 1 - u - v;
          const s = offset.copy(p[a]!).multiplyScalar(w).addScaledVector(p[b]!, u).addScaledVector(p[d]!, v);
          const grain = Math.sin(phase + s.x * 1951 + s.y * 583 - s.z * 897);
          const pore = Math.sin(s.y * 1121 + s.x * 401 + s.z * 1597 + 2 * grain);
          const core = face < 6;
          const cortex = aFibre!.getX(ia) * w + aFibre!.getX(ib) * u + aFibre!.getX(id) * v;
          const shell = core ? 0.08 : cortex;
          const shade = aFibre!.getY(ia) * w + aFibre!.getY(ib) * u + aFibre!.getY(id) * v;
          const fresh = Math.min(1, Math.max(0, 1.08 - 1.62 * shell + 0.41 * grain + 0.13 * pore));
          const light = gain * Math.min(1, (0.51 + 0.57 * shade) * (0.92 + 0.16 * pore + 0.11 * grain));
          tint.setXYZW(vertex, (0.41 + 0.45 * shell - 0.10 * fresh) * light,
            (0.17 + 0.56 * shell) * (1 - fresh * 0.88) * light,
            (0.11 + 0.48 * shell) * (1 - fresh * 0.83) * light, 0.84 + 0.13 * pore);
          mat.setXYZW(vertex, 0.74 - wet * (0.32 + 0.20 * fresh) + 0.15 * grain, 0, 0, 0);
          if (Math.max(w, u, v) < 1) {
            const rad = lever.copy(s).projectOnPlane(this.side);
            s.addScaledVector(rad, 0.15 * pore - 0.13 * (1 - cortex));
          }
          xyz.setXYZ(vertex, s.x, s.y, s.z);
          const next = vertex + edge + 1;
          if (col < edge) indices.push(vertex, vertex + 1, next);
          if (col + 1 < edge) indices.push(vertex + 1, next + 1, next);
        }
      }
    }
    const geometry = this.mesh.geometry;
    geometry.setIndex(indices);
    geometry.setAttribute('position', xyz);
    geometry.setAttribute('aColor', tint);
    geometry.setAttribute('aMat', mat);
    geometry.setAttribute('uv', new Float32BufferAttribute(new Float32Array(2 * count), 2));
    geometry.setAttribute('aSkinQuat', new Float32BufferAttribute(new Float32Array(4 * count), 4));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
  }

  strike(at: V, direction: V, strength: number): void {
    if (direction.lengthSq() < 1e-12) return;
    this.rest = 0;
    const push = impulse.copy(direction).normalize().multiplyScalar(Math.min(4, strength * 1.72));
    this.velocity.add(push).clampLength(0, 7);
    lever.subVectors(at, this.centre).clampLength(0, this.radius);
    this.spin.addScaledVector(axis.crossVectors(lever, push), 0.31 / this.gyration2).clampLength(0, 54);
  }

  private step(plane?: ContactPlane, contact?: StripContact, fraction = 1): void {
    contact?.begin(this);
    this.velocity.y -= H * 10.8;
    this.centre.addScaledVector(this.velocity, H);
    const turn = this.mesh.quaternion;
    const angle = this.spin.length() * H;
    if (angle > 1e-7) turn.premultiply(rotation.setFromAxisAngle(axis.copy(this.spin).normalize(), angle)).normalize();
    this.spin.multiplyScalar(0.995);
    contact?.resolve(this, H, fraction, this.gyration2);
    if (!plane) { this.rest = 0; return; }
    const n = plane.normal;
    let height = offset.subVectors(this.centre, plane.point).dot(n);
    if (height > this.radius + EPS) { this.rest = 0; return; }
    let low = Infinity;
    for (const p of this.corners) {
      offset.copy(p).applyQuaternion(turn);
      const h = offset.dot(n);
      if (h < low) { low = h; lever.copy(offset); }
    }
    height += low;
    if (height > EPS) { this.rest = 0; return; }
    this.centre.addScaledVector(n, EPS - height);
    this.leaf.point.copy(this.centre).add(lever).addScaledVector(n, -EPS);
    // Only the lowest corner transfers momentum. Resolve against the
    // receiver's velocity so a moving tray can carry a resting fragment.
    speed.crossVectors(this.spin, lever).add(this.velocity).sub(plane.velocity);
    const approach = -speed.dot(n);
    if (approach > 0) {
      const normal = approach * (approach > 0.62 ? 1.26 : 1) /
        (1 + axis.crossVectors(lever, n).lengthSq() / this.gyration2);
      const friction = speed.addScaledVector(n, approach).clampLength(0, normal * 0.59);
      impulse.copy(n).multiplyScalar(normal).addScaledVector(friction, -0.71);
      this.velocity.add(impulse);
      this.spin.addScaledVector(axis.crossVectors(lever, impulse), 1 / this.gyration2).multiplyScalar(0.74).clampLength(0, 50);
      if (approach > 0.37) this.leaf.contact = 1;
    }
    const relative = speed.subVectors(this.velocity, plane.velocity);
    const small = relative.lengthSq() + this.gyration2 * this.spin.lengthSq() < 0.033;
    if (small) {
      this.velocity.copy(plane.velocity);
      this.spin.multiplyScalar(0.3);
      this.rest += H;
      if (this.rest > 0.22) this.spin.setScalar(0);
    } else this.rest = 0;
  }

  update(dt: number, plane?: ContactPlane, contact?: StripContact): void {
    this.age += dt;
    this.leaf.last.copy(this.centre);
    this.leaf.contact = 0;
    if (plane && this.rest > 0.22 && this.velocity.distanceToSquared(plane.velocity) < 1e-8 &&
        plane.velocity.lengthSq() < 1e-8) return;
    this.remainder += Math.min(0.1, dt);
    const steps = Math.floor((this.remainder + 1e-9) / H);
    this.remainder -= H * steps;
    const active = steps && contact?.scan(this, H * steps) ? contact : undefined;
    for (let i = 0; i < steps; i++) this.step(plane, active, 1 / (steps - i));
    this.mesh.position.copy(this.centre);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
  }
}
