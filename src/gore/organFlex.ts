import { Quaternion, Vector3, Vector4, type InstancedMesh } from 'three';
import type { OrganSection } from '../characters/anatomy/organId';
import { collapseAt, liningCells } from '../characters/anatomy/organMaterial';
import { volume6, projectVolume } from '../characters/anatomy/tetra';
import type { OrganPiece } from './organPressure';

const p0 = new Vector3(), p1 = new Vector3(), gravity = new Vector3(), brake = new Vector3();
const inv = new Quaternion(), turn = new Quaternion();
const zero = new Vector3();
const candidate = new Vector4();

// Most vertices are already within the bound. Avoid normalising every
// velocity twice per substep when only the fastest ones need a limit.
function cap(v: Vector3, max: number): void {
  const n = v.lengthSq();
  if (n > max * max) v.multiplyScalar(max / Math.sqrt(n));
}

/** A small independent solve on the clipped cells. Surviving whole
 * cells anchor the lining to the moving piece. The broad bend, flattening
 * and final smooth contact limit are still shared with the ordinary mesh. */
export class OrganFlex {
  readonly rest: Float32Array;
  readonly p: Float32Array;
  readonly cells: Uint16Array;
  readonly volume: Float32Array;
  private readonly lambda: Float32Array;
  private readonly velocity: Float32Array;
  private readonly previous: Float32Array;
  private readonly mobile: Uint16Array;
  private readonly weights: Float32Array;
  private readonly sides: Uint16Array;
  private readonly lengths: Float32Array;
  private readonly priorVelocity = new Vector3();
  private readonly priorRotation = new Quaternion();
  private readonly kick = new Vector3();
  private readonly seat = new Vector4(0,0,0,0);
  private readonly side = new Vector4(0,0,0,0);
  private ready = false;
  private quiet = 0;
  peak = 0;
  steps = 0;

  static fit(section: OrganSection, scale: Vector3): OrganFlex | undefined {
    if (!section.material) return;
    const cells = liningCells(section);
    if (!cells.length) return;
    if (cells.length > 4 * 2400) {
      // Keep every lining vertex and edge. Share the volume budget
      // across the full wall when a large channel crosses the core.
      const reduced = new Uint16Array(4 * 2400);
      for (let i = 0; i < 2400; i++) {
        const k = 4 * Math.floor(i * cells.length / reduced.length);
        for (let j = 0; j < 4; j++) reduced[4*i+j] = cells[k+j]!;
      }
      return new OrganFlex(section, scale, reduced);
    }
    return new OrganFlex(section, scale, cells);
  }

  private constructor(s: OrganSection, scale: Vector3, cells: Uint16Array) {
    const m = s.material!, n = s.lining.length, { shape } = m;
    this.rest = new Float32Array(3 * (n + m.field.length));
    this.cells = cells;
    this.weights = new Float32Array(n + m.field.length);
    const active: number[] = [], sides: number[] = [], lengths: number[] = [];
    for (let i = 0; i < n; i++) {
      p0.fromArray(s.points, i * 3).multiply(scale).toArray(this.rest, i * 3);
      if (s.lining[i]) {
        this.weights[i] = 0.42 + 0.58 * s.lining[i]! / 127;
        active.push(i);
      }
    }
    // Resolve only the interior anchor points actually used by a cut.
    for (const i of cells) if (i >= n) {
      collapseAt(m, p0.fromArray(shape.points, (i - n) * 3)).divide(shape.bounds).multiply(scale).toArray(this.rest, i * 3);
    }
    this.p = this.rest.slice();
    this.velocity = new Float32Array(3 * n);
    this.previous = new Float32Array(3 * n);
    this.mobile = new Uint16Array(active);
    // Each directed side of the closed triangle surface has a twin.
    // Visit just one, without a per-frame neighbour search or hash.
    const f = s.faces;
    for (let i = 0; i < f.length; ++i) {
      const a = f[i]!, b = f[i % 3 === 2 ? i - 2 : i + 1]!;
      if (a >= b || !this.weights[a] && !this.weights[b]) continue;
      sides.push(a, b);
      lengths.push(p0.fromArray(this.p, a * 3).distanceTo(p1.fromArray(this.p, b * 3)));
    }
    this.sides = new Uint16Array(sides);
    this.lengths = new Float32Array(lengths);
    this.volume = new Float32Array(cells.length / 4);
    this.lambda = new Float32Array(this.volume.length);
    for (let i = 0; i < cells.length; i += 4) {
      this.volume[i/4] = volume6(this.p, 3*cells[i], 3*cells[i+1], 3*cells[i+2], 3*cells[i+3]);
    }
  }

  /** Rebuild after another cut without restarting the surviving wall.
   * Match the actual material edge, never its transient buffer index. */
  carry(old: OrganFlex, previous: OrganSection, current: OrganSection, output: Float32Array): void {
    if (!previous.material || !current.material || previous.material.shape !== current.material.shape) return;
    const lookup = new Map<number, number>();
    const was = previous.material.keys, now = current.material.keys;
    for (const index of old.mobile) lookup.set(was[index]!, index);
    for (const index of this.mobile) {
      const prior = lookup.get(now[index]!);
      if (prior === undefined) continue;
      for (let k = 0; k < 3; k++) {
        const i = index*3+k, j = prior*3+k;
        output[i] = this.p[i] = this.rest[i] + old.p[j] - old.rest[j];
        this.velocity[i] = old.velocity[j];
      }
    }
    this.priorVelocity.copy(old.priorVelocity);
    this.priorRotation.copy(old.priorRotation);
    this.ready = old.ready;
  }

  /** Quivers apply only to the soft wall. The caller continues to own
   * the rigid body and its gameplay impulse. */
  disturb(dir: Vector3, amount: number): void {
    this.kick.addScaledVector(dir, amount).clampLength(0, 3);
    this.quiet = 0;
  }

  private edges(): void {
    const p = this.p, w = this.weights;
    for (let j = 0; j < this.sides.length; j += 2) {
      const a = this.sides[j], b = this.sides[j+1];
      const i = 3 * a, k = 3 * b;
      const x = p[k]-p[i], y = p[k+1]-p[i+1], z = p[k+2]-p[i+2];
      const d = Math.sqrt(x*x + y*y + z*z);
      if (d < 1e-6) continue;
      const f = 0.39 * (d - this.lengths[j/2]) / (d * (w[a] + w[b]));
      const u = w[a]*f, v = w[b]*f;
      p[i] += u*x; p[i+1] += u*y; p[i+2] += u*z;
      p[k] -= v*x; p[k+1] -= v*y; p[k+2] -= v*z;
    }
  }

  private limit(plane: Vector4): void {
    if (!plane.x && !plane.y && !plane.z) return;
    const p = this.p;
    for (let j = 0; j < this.mobile.length; j++) {
      const i = 3 * this.mobile[j];
      const d = plane.x*p[i] + plane.y*p[i+1] + plane.z*p[i+2] + plane.w;
      if (d >= 0.015) continue;
      const correction = Math.min(0.036, (0.015 - d) * 0.38);
      p[i] += plane.x * correction; p[i+1] += plane.y * correction; p[i+2] += plane.z * correction;
    }
  }

  private solve(h: number, dry: boolean, passes: number): number {
    const { velocity: v, previous: old, rest, p, cells: t, weights: w, lambda } = this;
    // A longer substep lets the lining travel further between projections.
    // Blend in a firmer spring and more damping up to 1/60 s so switching
    // cost tiers does not suddenly leave the rim hanging loose.
    const extra = Math.max(0, 120 * h - 1);
    const stiffness = (dry ? 1780 : 960) * (1 + 1.5 * extra);
    const damp = 1 / (1 + (dry ? 25 : 12) * h * (1 + 0.7 * extra));
    for (let j = 0; j < this.mobile.length; j++) {
      const id = this.mobile[j], i = 3 * id;
      const spring = stiffness * (1 - 0.62 * w[id]);
      for (let k = i; k < i+3; k++) {
        old[k] = p[k];
        const g = k === i ? gravity.x : k === i+1 ? gravity.y : gravity.z;
        v[k] = (v[k] + ((rest[k] - p[k]) * spring + g * w[id]) * h) * damp;
        p[k] += h * v[k];
      }
    }
    const alpha = 2.4e-10 / (h*h);
    for (let pass = 0; pass < passes; pass++) {
      this.edges();
      for (let k = 0, i = 0; i < t.length; k++, i += 4) {
        if (Math.abs(this.volume[k]) < 1e-9) continue;
        lambda[k] = projectVolume(p, 3*t[i], 3*t[i+1], 3*t[i+2], 3*t[i+3], this.volume[k], alpha, pass ? lambda[k] : 0, w);
      }
      this.limit(this.side);
      this.limit(this.seat);
    }
    let vmax = 0, peak = 0;
    for (let j = 0; j < this.mobile.length; j++) {
      const i = this.mobile[j] * 3;
      p0.fromArray(p, i).sub(p1.fromArray(rest, i));
      const sq = p0.lengthSq();
      peak = Math.max(peak, sq);
      if (sq > 0.145 ** 2) p0.multiplyScalar(0.145 / Math.sqrt(sq)).add(p1).toArray(p, i);
      p0.fromArray(p, i).sub(p1.fromArray(old, i)).multiplyScalar(1/h);
      cap(p0, 5.2);
      vmax = Math.max(vmax, p0.lengthSq());
      p0.toArray(v, i);
    }
    this.peak = Math.max(this.peak, Math.min(0.145, Math.sqrt(peak)));
    this.steps++;
    return vmax;
  }

  private plane(mesh: InstancedMesh, key: string, plane: Vector4): boolean {
    const a = mesh.geometry.getAttribute(key);
    const m = mesh.instanceMatrix.array;
    const x = a.getX(0), y = a.getY(0), z = a.getZ(0);
    candidate.set(x*m[0]+y*m[1]+z*m[2], x*m[4]+y*m[5]+z*m[6], x*m[8]+y*m[9]+z*m[10], a.getW(0));
    const d = Math.sqrt(candidate.x**2 + candidate.y**2 + candidate.z**2);
    if (d > 1e-7) candidate.multiplyScalar(1/d);
    else candidate.setScalar(0);
    if (Math.abs(plane.w - candidate.w) + Math.abs(plane.x - candidate.x) +
        Math.abs(plane.y - candidate.y) + Math.abs(plane.z - candidate.z) < 0.001) return false;
    plane.copy(candidate);
    return true;
  }

  advance(dt: number, c: OrganPiece, mesh: InstancedMesh, dry: boolean, output: Float32Array, reduced = false): boolean {
    if (!(dt > 0)) return false;
    const resting = c.restedAt >= 0;
    const velocity = resting ? zero : c.v;
    inv.copy(c.q).invert();
    if (!this.ready) this.priorRotation.copy(c.q);
    turn.multiplyQuaternions(inv, this.priorRotation);
    const change = this.plane(mesh, 'aOrganSeat', this.seat);
    if (this.plane(mesh, 'aOrganSide', this.side) || change || !resting) this.quiet = 0;
    if (this.quiet > 0.12) return false;
    const size = Math.max(0.04, c.size);
    // Under load, reduce iterations on secondary pieces. Every wall
    // still gets the full motion, both planes and all of its constraints
    // on this frame. Give a fresh cut or sharp stop its second pass.
    const time = Math.min(1/30, dt), steps = Math.ceil(time * (reduced ? 60 : 120));
    brake.subVectors(this.priorVelocity, velocity).add(this.kick).applyQuaternion(inv)
      .multiplyScalar((dry ? 0.039 : 0.089) / size).clampLength(0, 4.9);
    const passes = reduced && this.ready && !this.kick.lengthSq() && brake.lengthSq() < 2.25 ? 1 : 2;
    gravity.set(0, dry ? -0.24 : -0.88, 0).applyQuaternion(inv).multiplyScalar(1 / size);
    this.priorRotation.copy(c.q);
    this.priorVelocity.copy(velocity);
    this.kick.setScalar(0);
    this.ready = true;
    for (let j = 0; j < this.mobile.length; j++) {
      const n = this.mobile[j], i = 3*n;
      p0.fromArray(this.p, i);
      p1.copy(p0).applyQuaternion(turn).sub(p0).multiplyScalar(0.19 / time);
      cap(p1, 1.3);
      p0.fromArray(this.velocity, i).addScaledVector(p1, this.weights[n]).addScaledVector(brake, this.weights[n]);
      cap(p0, 5.2);
      p0.toArray(this.velocity, i);
    }
    let max = 0;
    for (let j = 0; j < steps; j++) max = Math.max(max, this.solve(time/steps, dry, passes));
    if (resting && max < 0.0009) this.quiet += time;
    else this.quiet = 0;
    for (let j = 0; j < this.mobile.length; j++) {
      const i = 3*this.mobile[j];
      output[i] = this.p[i]; output[i+1] = this.p[i+1]; output[i+2] = this.p[i+2];
    }
    return true;
  }
}
