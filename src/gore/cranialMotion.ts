/** Each fitted strip has one buried ring and four free rings. Motion lives
 * in the strip mesh's frame, including on a rotated exit lining. */
import * as THREE from 'three';

const V = THREE.Vector3;
export const ROWS = 5, SIDES = 6;
const TIP = ROWS - 1, MAX_HITS = 8, MAX_AGE = 0.09;
export interface Strip {
  first: number;
  end: number;
  root: THREE.Vector3;
  layer: 'soft' | 'hard' | 'cord';
  seed: number;
  remaining: number;
  kick: number;
  struckAt: number;
  edge?: Edge;
}
export interface Rim {
  strips: Strip[];
  rest: Float32Array;
  normals?: Float32Array;
  site: 'section' | 'socket' | 'mouth' | 'exit';
  phase: number;
}
export interface RimBinding { mesh: THREE.Mesh; rim: Rim }

const v = new V(), d = new V(), next = new V(), gravity = new V(), impulse = new V();
const headPoint = new V(), origin = new V(), oldAxis = new V(), newAxis = new V();
const twist = new THREE.Quaternion(), intoMesh = new THREE.Quaternion(), carry = new THREE.Quaternion();
const orientation = new THREE.Quaternion(), inverse = new THREE.Quaternion(), transport = new THREE.Quaternion();
const velocityChange = new THREE.Matrix4(), rotation = new THREE.Matrix4();
const row = () => Array.from({ length: ROWS }, () => new V());
const equilibrium = row();

class Edge {
  readonly centre = row();
  private readonly offset = row();
  private readonly rate = row();
  private readonly link = row();
  private readonly length = new Float32Array(ROWS);
  private span = 0;

  /** A deeper cut can rebuild every wall. Reuse the surviving rings and
   * project their current displacement onto the replacement link lengths. */
  fit(rim: Rim, strip: Strip): void {
    const first = strip.first - rim.strips[0]!.first;
    this.span = 0;
    for (let i = 0; i < ROWS; i++) {
      const p = this.centre[i]!.setScalar(0);
      for (let k = 0; k < SIDES; k++) p.add(v.fromArray(rim.rest, 3 * (first + SIDES * i + k)));
      p.multiplyScalar(1 / SIDES);
      if (!i) continue;
      this.length[i] = this.link[i]!.subVectors(p, this.centre[i - 1]!).length();
      this.span += this.length[i]!;
      this.limit(i, this.offset[i - 1]!, this.offset[i]!);
    }
  }

  private limit(i: number, before: THREE.Vector3, value: THREE.Vector3): void {
    const len = this.length[i]!, link = this.link[i]!;
    // Limit the turn before projecting length, so the strip cannot fold
    // inside out when the head covers its whole length in one frame.
    value.sub(before).clampLength(0, 0.78 * len).add(link)
      .clampLength(0.91 * len, 1.07 * len).sub(link).add(before);
  }

  step(strip: Strip, dt: number, reset: boolean, scale: number): void {
    const cord = strip.layer === 'cord';
    const spring = (cord ? 610 : 1050) + 590 * strip.seed;
    const coupling = cord ? 1400 : 2200;
    const steps = Math.min(8, Math.ceil(dt * 120));
    const h = steps ? dt / steps : 0, damping = Math.exp(-h * (cord ? 14 : 17));
    const drop = Math.min(this.span * 0.46, 9.81 * scale / spring);
    // A restored or distant wall starts in gravitational equilibrium. The
    // response to a new contact adds to the current motion, even mid-swing.
    for (let i = 1; i < ROWS; i++) {
      const t = i / TIP;
      const rest = equilibrium[i]!.copy(gravity).multiplyScalar(drop * t * (0.28 + 0.72 * t));
      this.limit(i, equilibrium[i - 1]!, rest);
      const x = this.offset[i]!, u = this.rate[i]!;
      if (reset) {
        x.copy(rest);
        u.setScalar(0);
      } else {
        x.applyQuaternion(carry);
        u.applyQuaternion(carry);
      }
      u.addScaledVector(impulse, t * (0.4 + 0.6 * t)).clampLength(0, 1.65 * scale);
    }
    for (let s = 0; s < steps; s++) {
      // Coupled springs transmit a local displacement along the fitted arc.
      for (let i = 1; i < ROWS; i++) {
        const x = this.offset[i]!, u = this.rate[i]!;
        d.subVectors(equilibrium[i]!, x);
        u.addScaledVector(d, spring * h);
        v.subVectors(this.offset[i - 1]!, equilibrium[i - 1]!).add(d);
        u.addScaledVector(v, coupling * h);
        if (i > 1) this.rate[i - 1]!.addScaledVector(v, -coupling * h);
      }
      for (let i = 1; i < ROWS; i++) {
        const x = this.offset[i]!, u = this.rate[i]!;
        next.copy(x).addScaledVector(u, damping * h);
        this.limit(i, this.offset[i - 1]!, next);
        u.subVectors(next, x).multiplyScalar(1 / h);
        x.copy(next);
      }
    }
  }

  /** Orient both the fitted cross section and its wet highlights along the
   * new tangent. The buried row and the original texture coordinates stay put. */
  orient(i: number): THREE.Vector3 {
    const j = Math.min(TIP, i + 1);
    oldAxis.subVectors(this.centre[j]!, this.centre[i - 1]!);
    newAxis.copy(oldAxis).add(this.offset[j]!).sub(this.offset[i - 1]!);
    twist.setFromUnitVectors(oldAxis.normalize(), newAxis.normalize());
    return this.offset[i]!;
  }
}

interface Contact {
  entry: THREE.Vector3;
  exit: THREE.Vector3;
  dir: THREE.Vector3;
  radius: number;
  exitRadius: number;
  at: number;
}

function load(distance: number, radius: number, scale: number): number {
  const r = Math.min(radius / scale, 0.048);
  const fade = THREE.MathUtils.smoothstep(distance / scale, r * 0.68, 0.043 + 1.45 * r);
  return (0.32 + 16 * r) * (1 - fade);
}

function changedRange(attr: THREE.BufferAttribute, first: number, count: number): void {
  attr.clearUpdateRanges();
  attr.addUpdateRange(3 * first, count);
  attr.needsUpdate = true;
}

/** Only the head transform is shared. Its finite difference is an affine
 * velocity field, so opposite sides get opposite impulses during a roll. */
export class CranialMotion {
  private readonly previous = new THREE.Matrix4();
  private readonly velocity = new THREE.Matrix4();
  private readonly facing = new THREE.Quaternion();
  private readonly hits: Contact[] = [];
  private count = 0;
  private last = -Infinity;
  private idle = 0;

  inherit(before: Rim, after: Rim): void {
    for (let i = 0; i < after.strips.length; i++) {
      const prior = before.strips[i]!, strip = after.strips[i]!;
      strip.remaining = Math.min(strip.remaining, prior.remaining);
      if (prior.edge && strip.remaining) {
        strip.edge = prior.edge;
        prior.edge = undefined;
        strip.edge.fit(after, strip);
      }
    }
  }

  hit(entry: THREE.Vector3, exit: THREE.Vector3 | undefined, at: number, dir: THREE.Vector3,
    radius: number, exitRadius: number): void {
    // Keep the beginning and the latest sample of an unusually dense volley.
    if (this.count && at - this.hits[this.count - 1]!.at > MAX_AGE) this.count = 0;
    const slot = Math.min(this.count, MAX_HITS - 1);
    const c = this.hits[slot] ??= { entry: new V(), exit: new V(), dir: new V(), at, radius, exitRadius };
    c.entry.copy(entry);
    c.exit.copy(exit ?? entry);
    c.dir.copy(dir);
    c.at = at;
    c.radius = radius;
    c.exitRadius = exit ? exitRadius : 0;
    this.count = slot + 1;
  }

  update(active: RimBinding[], matrix: THREE.Matrix4, now: number, dt: number, scale: number,
    near: boolean, dirty: boolean): void {
    if (!dirty && ((!near && this.last === -Infinity) || dt <= 0)) return;
    orientation.setFromRotationMatrix(rotation.extractRotation(matrix));
    const moved = origin.setFromMatrixPosition(matrix).distanceToSquared(v.setFromMatrixPosition(this.previous));
    const turn = Math.abs(orientation.dot(this.facing));
    const reset = !near || now - this.last > 0.12 || now < this.last || dt > 0.12 || moved > 0.16 || turn < 0.65;
    this.last = near ? now : -Infinity;
    if (reset || dirty || moved > 1e-10 || turn < 1 - 1e-9) this.idle = 0;
    if (this.idle > 1.2) return;
    const elapsed = near && dt > 0 && dt <= 0.12 ? Math.min(dt, 1 / 15) : 0;
    this.idle += elapsed;
    inverse.copy(orientation).invert();
    transport.multiplyQuaternions(inverse, this.facing);
    this.facing.copy(orientation);
    // The final homogeneous coordinate stays one. Multiplying this matrix
    // by a head-local point yields the change in carrier velocity there.
    const speed = this.velocity.elements;
    for (let i = 0; i < 15; i++) {
      const current = reset ? 0 : dt > 0 ? (matrix.elements[i]! - this.previous.elements[i]!) / dt : speed[i]!;
      velocityChange.elements[i] = reset ? 0 : speed[i]! - current;
      speed[i] = current;
    }
    this.previous.copy(matrix);
    for (const { mesh, rim } of active) {
      intoMesh.copy(mesh.quaternion).invert();
      carry.multiplyQuaternions(intoMesh, transport).multiply(mesh.quaternion);
      gravity.set(0, -1, 0).applyQuaternion(inverse).applyQuaternion(intoMesh);
      let changed = dirty;
      for (const strip of rim.strips) {
        if (strip.layer === 'hard' || !strip.remaining || (!near && !strip.edge)) continue;
        changed = true;
        const fresh = !strip.edge;
        const edge = strip.edge ??= new Edge();
        if (fresh) edge.fit(rim, strip);
        headPoint.copy(strip.root).lerp(edge.centre[TIP]!, 0.7 * strip.remaining)
          .applyQuaternion(mesh.quaternion).add(mesh.position);
        impulse.copy(headPoint).applyMatrix4(velocityChange).applyQuaternion(inverse)
          .multiplyScalar(0.54).clampLength(0, 1.28 * scale);
        for (let j = 0; near && j < this.count; j++) {
          const c = this.hits[j]!;
          if (now - c.at > MAX_AGE || now < c.at) continue;
          const weight = Math.max(load(headPoint.distanceTo(c.entry), c.radius, scale),
            c.exitRadius ? load(headPoint.distanceTo(c.exit), c.exitRadius, scale) : 0);
          impulse.addScaledVector(c.dir, weight * scale);
        }
        impulse.applyQuaternion(intoMesh);
        edge.step(strip, elapsed, reset || fresh, scale);
      }
      if (changed) this.write(mesh, rim, dirty);
    }
    this.count = 0;
  }

  private write(mesh: THREE.Mesh, rim: Rim, dirty: boolean): void {
    const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    const normal = mesh.geometry.getAttribute('normal') as THREE.BufferAttribute;
    const first = rim.strips[0]!.first;
    for (const { first: start, end, root, remaining, edge } of rim.strips) {
      if (!dirty && (!remaining || !edge)) continue;
      for (let i = 0; i < ROWS; i++) {
        const offset = edge && i ? edge.orient(i) : undefined;
        const stop = i === TIP ? end : start + (i + 1) * SIDES;
        for (let k = start + i * SIDES; k < stop; k++) {
          const j = (k - first) * 3;
          v.fromArray(rim.rest, j);
          if (offset && edge) {
            const centre = edge.centre[i]!;
            v.sub(centre).applyQuaternion(twist).add(centre).add(offset);
            d.fromArray(rim.normals!, j).applyQuaternion(twist);
            normal.setXYZ(k, d.x, d.y, d.z);
          }
          if (remaining !== 1) v.sub(root).multiplyScalar(remaining).add(root);
          pos.setXYZ(k, v.x, v.y, v.z);
        }
      }
    }
    changedRange(pos, first, rim.rest.length);
    changedRange(normal, first, rim.rest.length);
  }
}
