import { Vector3 as V, type BufferAttribute, type InterleavedBufferAttribute, type Quaternion } from 'three';
import { layBend, takeBend } from './settledFolds';

/** A narrow 3 × 5 piece of the existing skinned tear mesh. The first row
 * shares the pose of the intact shirt. All other rows are free to curl. */
export interface Hem {
  start: number;
  azimuth: number;
}
export const ROWS = 5;
const count = 3 * ROWS;
const topology: { a: number; b: number; firmness: number }[] = [];
for (let i = 0; i < count; i++) {
  const row = i % ROWS;
  if (row) topology.push({ a: i - 1, b: i, firmness: 1 });
  if (row >= 2) topology.push({ a: i - 2, b: i, firmness: 0.14 });
  if (i >= ROWS && row) {
    topology.push({ a: i - ROWS, b: i, firmness: 0.81 });
    topology.push({ a: i - ROWS - 1, b: i, firmness: 0.34 });
    topology.push({ a: i - ROWS, b: i - 1, firmness: 0.34 });
  }
}
const delta = new V(), down = new V(), pull = new V(), p = new V();
const fixed = (i: number) => i % ROWS === 0;

/** Bind-space offsets allow intact vertices to keep blending their bone
 * weights. Rest lengths change only if a new opening removes more material. */
export class ClothStrip {
  private readonly rest = Array.from({ length: count }, () => new V());
  private readonly point = this.rest.map(() => new V());
  private readonly velocity = this.rest.map(() => new V());
  private readonly length = new Float32Array(topology.length);
  private readonly lift = new Float32Array(count);
  private crease?: Float32Array;
  private start = 0;
  azimuth = 0;

  fit(hem: Hem, source: ArrayLike<number>, preserve: boolean): void {
    this.azimuth = hem.azimuth;
    this.start = hem.start;
    for (let i = 0; i < count; i++) {
      const r = this.rest[i]!, q = this.point[i]!;
      if (preserve) q.sub(r);
      r.fromArray(source, (i + hem.start) * 3);
      const row = i % ROWS;
      this.lift[i] = Math.min(0.004 + row * 0.001, 0.67 * r.distanceTo(this.rest[i - row]!));
      if (preserve) q.add(r);
      else {
        q.copy(r);
        this.velocity[i]!.setScalar(0);
      }
    }
    for (let k = 0; k < topology.length; k++) {
      const e = topology[k]!;
      this.length[k] = this.rest[e.a]!.distanceTo(this.rest[e.b]!);
    }
  }

  park(): void {
    this.crease = undefined;
    for (const v of this.velocity) v.setScalar(0);
  }

  bend(data: Int16Array, at: number, load: boolean, moving: boolean): number {
    for (let i = 1; i < count; i++) {
      if (fixed(i)) continue;
      const q = this.point[i]!, r = this.rest[i]!, v = moving ? this.velocity[i] : undefined;
      at = load ? layBend(data, at, q, r, v) : takeBend(data, at, q, r, v);
    }
    return at;
  }

  step(out: BufferAttribute | InterleavedBufferAttribute, n: V, invRotation: Quaternion, change: V,
       reset: boolean, impulse: boolean, dt: number, dry = 0): boolean {
    down.set(0, -9.4 * (1 - dry), 0).applyQuaternion(invRotation);
    pull.copy(change).applyQuaternion(invRotation).clampLength(0, 1.9);
    if (impulse) pull.addScaledVector(n, 1.33);
    const q = this.point;
    if (dry > 0) {
      if (!this.crease) {
        this.crease = new Float32Array(count * 3);
        for (let i = 1; i < count; i++) delta.subVectors(q[i]!, this.rest[i]!).toArray(this.crease, i * 3);
      }
      pull.multiplyScalar(1 - 0.8 * dry);
    } else this.crease = undefined;
    // A restored or reappearing strip has no elapsed motion to integrate.
    const steps = reset && !impulse ? 0 : Math.min(8, Math.ceil(dt * 120));
    const h = dt / Math.max(1, steps);
    for (let i = 1; i < count; i++) {
      if (fixed(i)) continue;
      const v = this.velocity[i]!;
      if (reset) {
        q[i]!.copy(this.rest[i]!);
        v.setScalar(0);
      }
      v.addScaledVector(pull, (i % ROWS) / (ROWS - 1)).clampLength(0, 2.3);
    }
    for (let step = 0; step < steps; step++) {
      // Keep pre-projection positions in the velocity array until the
      // distance and contact constraints have been solved.
      for (let i = 1; i < count; i++) {
        if (fixed(i)) continue;
        const v = this.velocity[i]!;
        delta.subVectors(this.rest[i]!, q[i]!);
        if (this.crease) delta.addScaledVector(p.fromArray(this.crease, i * 3), dry);
        p.copy(q[i]!);
        v.addScaledVector(down, h).addScaledVector(delta, (42 + 650 * dry) * h).multiplyScalar(1 - (6.5 + 23 * dry) * h);
        q[i]!.addScaledVector(v, h);
        v.copy(p);
      }
      for (let pass = 0; pass < 3; pass++) {
        for (let k = 0; k < topology.length; k++) {
          const e = topology[k]!, a = q[e.a]!, b = q[e.b]!;
          delta.subVectors(b, a);
          const m = e.firmness * (1 - this.length[k]! / Math.max(0.00001, delta.length()));
          if (!fixed(e.a)) a.addScaledVector(delta, fixed(e.b) ? m : m * 0.5);
          if (!fixed(e.b)) b.addScaledVector(delta, fixed(e.a) ? -m : -m * 0.5);
        }
        // Local garment contact on the support plane of each rail. An
        // upturned or prone torso should catch the hanging material.
        for (let i = 1; i < count; i++) {
          const j = i % ROWS;
          if (!j) continue;
          const above = delta.subVectors(q[i]!, q[i - j]!).dot(n);
          q[i]!.addScaledVector(n, Math.max(0, this.lift[i]! - above));
        }
      }
      for (let i = 1; i < count; i++) {
        if (fixed(i)) continue;
        const v = this.velocity[i]!;
        v.subVectors(q[i]!, v).multiplyScalar(1 / h).clampLength(0, 2.6);
      }
    }
    return this.write(out);
  }

  write(out: BufferAttribute | InterleavedBufferAttribute): boolean {
    const q = this.point;
    let changed = false;
    for (let i = 1; i < count; i++) {
      if (fixed(i)) continue;
      const at = i + this.start, a = q[i]!;
      if (Math.abs(out.getX(at) - a.x) + Math.abs(out.getY(at) - a.y) + Math.abs(out.getZ(at) - a.z) < 0.00004) continue;
      out.setXYZ(at, a.x, a.y, a.z);
      changed = true;
    }
    return changed;
  }
}
