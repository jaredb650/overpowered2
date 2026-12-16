import type RAPIER from '@dimforge/rapier3d-compat';
import { Quaternion, Vector3 } from 'three';
import { CG, type PhysicsSystem } from '../core/contracts';
import { BED_SIZE as N, BED_STEP as DX, type PoolField } from '../render/poolField';
import type { Collider } from './liquidFlight';
import type { FixedSurface } from './stains';

const mid = (N - 1) / 2, count = N * N, cell = 0.0041, dt = 1 / 60;
const lip = 1, solid = 2;
const v = new Vector3(), pivot = new Vector3(), half = new Vector3(), origin = new Vector3();
const u = new Vector3(), w = new Vector3(), down = new Vector3();
const inv = new Quaternion(), rot = new Quaternion();
const delta = new Float64Array(count);
const neighbours = [1, -1, N, -N];

/** Work in the receiver's own XZ plane. A cell holds a share of the
 * original dose, never a source. Spread, a barrier entering a cell and
 * a planted sole redistribute it. Only the owner can debit the dose. */
export class PoolBed implements PoolField {
  readonly pixels = new Uint8Array(2 * count);
  readonly origin = new Vector3();
  readonly center = new Vector3();
  readonly edge = new Vector3();
  readonly outward = new Vector3();
  private readonly h = new Float64Array(count);
  private readonly grain = new Float32Array(count);
  private readonly rim = new Uint8Array(count);
  private readonly blocked = new Uint8Array(count);
  private readonly mask = new Uint8Array(count);
  private readonly leaving = new Float64Array(count);
  private readonly obstacles: Collider[] = [];
  private support!: FixedSurface;
  private peer?: PoolBed;
  private slab?: RAPIER.Cuboid;
  private at = 0;
  private steps = 0;
  private surveyed = false;
  private changed = false;
  private outlet = -1;
  private first = 0;
  x0 = 0;
  z1 = 0;
  width = 0;
  length = 0;
  radius = 0;
  dirty = false;
  scanAt = 0;
  drainAt = 0;
  active = false;
  presses = 0;
  displaced = 0;
  confined = false;

  constructor(readonly slot: number) {}

  start(now: number, p: Vector3, extent: Vector3, seed: number, ink: number, support: FixedSurface): void {
    this.support = support;
    this.active = true;
    this.surveyed = false;
    this.confined = false;
    this.first = this.at = this.scanAt = now;
    this.drainAt = now + 0.14;
    this.outlet = -1;
    this.presses = this.displaced = 0;
    this.origin.copy(p);
    // Key the outermost row to a real edge. Two flush neighbours then
    // meet at half a cell on each side even with unrelated inlet points.
    for (const axis of ['x', 'z'] as const) {
      const room = extent[axis] - Math.abs(p[axis]);
      if (room < mid * DX && extent[axis] >= DX) {
        this.origin[axis] = (Math.sign(p[axis]) || 1) * (extent[axis] - (Math.max(0, Math.floor(room / DX)) + 0.5) * DX);
      }
    }
    this.h.fill(0);
    this.pixels.fill(0);
    const ox = seed * 124;
    // Fixed surface variation pins some parts of the edge sooner than
    // others. A second arrival must overcome the same resistance.
    for (let z = 0, i = 0; z < N; z++) for (let x = 0; x < N; x++, i++) {
      const outside = Math.abs((x - mid) * DX + this.origin.x) > extent.x + 1e-5 ||
        Math.abs((z - mid) * DX + this.origin.z) > extent.z + 1e-5;
      this.rim[i] = !x || !z || x === N - 1 || z === N - 1 ? solid : outside ? lip : 0;
      this.grain[i] = 1 + 0.24 * Math.sin(ox + x * 0.61 + z * 0.28) +
        0.18 * Math.sin(z * 0.96 - x * 0.35 - ox) + 0.09 * Math.cos(ox + x * 2.14 + z * 2.3);
    }
    this.blocked.set(this.rim);
    this.add(now, this.origin, ink);
  }

  move(now: number, q: Quaternion): void {
    this.split();
    this.scanAt = now;
    // A previously quiet pool can run again when its support tilts.
    // Ignore tiny shifts and yaw about the world vertical.
    const before = v.set(0, -1, 0).applyQuaternion(inv.copy(this.support.rotation).invert());
    const after = down.set(0, -1, 0).applyQuaternion(inv.copy(q).invert());
    if (before.distanceToSquared(after) < 1e-6) return;
    this.steps = Math.max(this.steps, 46);
    this.first = now;
  }

  join(other?: PoolBed): void {
    if (!other || this.peer === other) return;
    this.split();
    other.split();
    this.peer = other;
    other.peer = this;
    this.changed = other.changed = true;
  }

  split(): void {
    if (!this.peer) return;
    this.changed = this.peer.changed = true;
    this.peer.peer = undefined;
    this.peer = undefined;
  }

  /** The edge stencil of a wet seam should see the other wet edge,
   * not a strip of air. Copy only colour samples across the join. The
   * real liquid remains on its own panel and follows it when separated. */
  private bridge(other: PoolBed): void {
    const a = this.support, b = other.support;
    inv.copy(b.rotation).invert();
    for (let i = N + 1; i < count - N - 1; i++) {
      if (this.rim[i] !== lip || this.blocked[i] !== lip) continue;
      let adjacent = false;
      for (const d of neighbours) if (this.h[i + d]! > cell * 0.08) { adjacent = true; break; }
      if (!adjacent) continue;
      v.copy(this.origin);
      v.x += (i % N - mid) * DX;
      v.z += (Math.floor(i / N) - mid) * DX;
      v.applyQuaternion(a.rotation).add(a.center).sub(b.center).applyQuaternion(inv);
      if (Math.abs(v.y - other.origin.y) > 0.003 || !other.covers(v)) continue;
      const j = other.index(v);
      // 255 is reserved for a filter sample outside this tile's
      // ownership. Only its neighbour actually shades this fragment.
      this.pixels[i * 2] = 255;
      this.pixels[i * 2 + 1] = other.pixels[j * 2 + 1]!;
    }
  }

  private index(p: Vector3): number {
    const x = mid + Math.round((p.x - this.origin.x) / DX);
    const z = mid + Math.round((p.z - this.origin.z) / DX);
    return x > 0 && z > 0 && x < N - 1 && z < N - 1 ? z * N + x : -1;
  }

  covers(p: Vector3): boolean {
    const i = this.index(p);
    return i >= 0 && !this.blocked[i] && this.h[i]! > cell * 0.10;
  }

  /** A bounding rectangle can be dry in its middle after a wipe. Only
   * lift from the nearest mobile cell, even for a split pool. */
  nearest(p: Vector3, out: Vector3): boolean {
    const x = (p.x - this.origin.x) / DX + mid;
    const z = (p.z - this.origin.z) / DX + mid;
    let best = Infinity, cellIndex = -1;
    for (let i = N + 1; i < count - N - 1; i++) {
      if (this.blocked[i] || this.h[i]! < cell * 0.10) continue;
      const d2 = (i % N - x) ** 2 + (Math.floor(i / N) - z) ** 2;
      if (d2 < best) { cellIndex = i; best = d2; }
    }
    if (cellIndex < 0) return false;
    out.copy(this.origin);
    out.x += (cellIndex % N - mid) * DX;
    out.z += (Math.floor(cellIndex / N) - mid) * DX;
    return true;
  }

  fits(p: Vector3): boolean {
    return Math.max(Math.abs(p.x - this.origin.x), Math.abs(p.z - this.origin.z)) < (mid - 4) * DX &&
      !this.blocked[this.index(p)];
  }

  add(now: number, p: Vector3, ink: number): void {
    const i = this.index(p);
    this.h[i] = this.h[i]! + ink;
    this.steps = 88;
    this.changed = true;
    this.first = this.at = now;
    this.drainAt = Math.max(this.drainAt, now + 0.08);
  }

  scale(ratio: number): void {
    for (let i = 0; i < count; i++) this.h[i] = this.h[i]! * ratio;
    this.changed = true;
    this.steps = Math.max(this.steps, 26);
  }

  private readonly collect = (c: Collider): boolean => {
    this.obstacles.push(c);
    return this.obstacles.length < 8;
  };

  /** Query one thin slab above the face, sharing the main support budget.
   * Rasterise oriented boxes only after Rapier has returned. Project the
   * cell into all three box axes, including for a tilted or tumbling prop. */
  survey(now: number, physics: PhysicsSystem, s: FixedSurface): void {
    const { world, R } = physics;
    const slab = this.slab ??= new R.Cuboid(mid * DX, 0.004, mid * DX);
    pivot.copy(this.origin);
    pivot.y += 0.006;
    pivot.applyQuaternion(s.rotation).add(s.center);
    this.obstacles.length = 0;
    world.intersectionsWithShape(pivot, s.rotation, slab, this.collect,
      R.QueryFilterFlags.EXCLUDE_SENSORS, 0xffff0000 | CG.World | CG.Debris, s.collider!);
    this.mask.set(this.rim);
    for (const c of this.obstacles) {
      if (c.shapeType() !== R.ShapeType.Cuboid || !c.halfExtents(half)) continue;
      c.rotation(inv);
      c.translation(v);
      inv.invert();
      rot.copy(inv).multiply(s.rotation);
      u.set(DX, 0, 0).applyQuaternion(rot);
      w.set(0, 0, DX).applyQuaternion(rot);
      origin.subVectors(pivot, v).applyQuaternion(inv).addScaledVector(u, -mid).addScaledVector(w, -mid);
      half.x += 0.38 * (Math.abs(u.x) + Math.abs(w.x));
      half.y += 0.38 * (Math.abs(u.y) + Math.abs(w.y));
      half.z += 0.38 * (Math.abs(u.z) + Math.abs(w.z));
      for (let z = 1; z < N - 1; z++) {
        v.copy(origin).addScaledVector(w, z);
        for (let x = 1; x < N - 1; x++) {
          v.add(u);
          if (Math.abs(v.x) <= half.x && Math.abs(v.y) <= half.y && Math.abs(v.z) <= half.z) this.mask[z * N + x] = solid;
        }
      }
    }
    this.obstacles.length = 0;
    this.surveyed = true;
    this.scanAt = now + (this.steps ? 0.046 : 0.14);
    for (let i = N + 1; i < count - N - 1; i++) {
      if (this.mask[i] !== this.blocked[i]) {
        this.steps = Math.max(this.steps, 46);
        this.changed = true;
      }
      if (this.mask[i] !== solid || this.h[i]! <= 0) continue;
      // Squeeze newly covered cells out under the nearest edge. Never
      // hop an old wall. A covered pocket can stay trapped until freed.
      let target = -1, nearest = 8;
      for (const d of neighbours) {
        for (let dist = 1; dist < nearest; dist++) {
          const j = i + d * dist;
          if (this.blocked[j] !== 0 || this.rim[j]) break;
          if (!this.mask[j]) { nearest = dist; target = j; break; }
        }
      }
      if (target >= 0) {
        this.h[target] = this.h[target]! + this.h[i]!;
        this.h[i] = 0;
        this.displaced++;
        this.changed = true;
      }
    }
    this.blocked.set(this.mask);
  }

  /** A boot flattens a capsule along its heading. Advance the squeezed
   * liquid towards the two sides one cell at a time, stopping at a bank. */
  press(local: Vector3, dir: Vector3): void {
    if (!this.surveyed) return;
    const ax = (local.x - this.origin.x) / DX + mid, az = (local.z - this.origin.z) / DX + mid;
    const dx = dir.x, dz = dir.z;
    delta.fill(0);
    for (let i = N + 1; i < count - N - 1; i++) {
      if (!this.h[i] || this.blocked[i]) continue;
      const x = i % N - ax, z = Math.floor(i / N) - az;
      const along = x * dx + z * dz, side = x * dz - z * dx;
      const dist = Math.hypot(side, Math.max(0, Math.abs(along - 0.8) - 4.8));
      if (dist > 3.6) continue;
      let j = i;
      const sign = side < 0 ? -1 : 1;
      for (let k = 1; k < 5.8 - dist; k++) {
        const next = i + Math.round(k * (sign * dz + 0.29 * dx) * 0.95) +
          Math.round(k * (0.29 * dz - sign * dx) * 0.95) * N;
        const step = next - j;
        if (this.blocked[next] !== 0) break;
        // Crossing a diagonal also requires both adjacent sides free.
        if (Math.abs(step) > 1 && Math.abs(step) !== N) {
          const row = Math.sign(step) * N;
          if (this.blocked[j + row] || this.blocked[next - row]) break;
        }
        j = next;
      }
      const amount = this.h[i]! * 0.89;
      delta[i] = delta[i]! - amount;
      delta[j] = delta[j]! + amount;
    }
    for (let i = 0; i < count; i++) this.h[i] = this.h[i]! + delta[i]!;
    this.steps = Math.max(this.steps, 44);
    this.changed = true;
    this.presses++;
  }

  /** One explicit shallow-film step. The four fluxes together never
   * spend all the sender's height. Dry cells have a capillary threshold,
   * wetted channels a much lower one. Keep equal and opposite changes. */
  private flow(): void {
    const h = this.h, b = this.blocked;
    delta.fill(0);
    for (let i = N + 1; i < count - N - 1; i++) {
      const a = h[i]!;
      if (a < 1e-7 || b[i]) continue;
      for (let k = 0; k < 4; k++) {
        const j = i + neighbours[k]!;
        if (b[j]) {
          if (b[j] === solid) this.confined = true;
          continue;
        }
        const g = (k < 2 ? down.x : down.z) * (k & 1 ? -1 : 1);
        const pin = this.grain[j]! * (h[j]! < cell * 0.14 ? 1.05 : 0.034);
        const excess = a - h[j]! + cell * (g * 2.8 - pin);
        if (excess <= 0) continue;
        const q = Math.min(a, excess) * 0.212;
        delta[i] = delta[i]! - q;
        delta[j] = delta[j]! + q;
      }
    }
    for (let i = 0; i < count; i++) h[i] = h[i]! + delta[i]!;
  }

  advance(now: number): boolean {
    if (this.surveyed && this.steps && now - this.at >= dt) {
      down.set(0, -1, 0).applyQuaternion(inv.copy(this.support.rotation).invert());
      const n = Math.min(this.steps, 9, Math.floor((now - this.at) / dt));
      for (let i = 0; i < n; i++) this.flow();
      this.at = Math.max(now - 0.15, this.at + n * dt);
      this.steps -= n;
      this.changed = true;
    } else if (!this.steps) this.at = now;
    return this.refresh();
  }

  refresh(): boolean {
    if (!this.changed) return false;
    this.changed = false;
    this.dirty = true;
    let x0 = mid, z0 = mid, x1 = mid, z1 = mid;
    let best = 0;
    this.outlet = -1;
    for (let i = N + 1; i < count - N - 1; i++) {
      if (this.rim[i] === lip) {
        this.pixels[i * 2] = this.pixels[i * 2 + 1] = 0;
        continue;
      }
      const level = this.h[i]! / cell;
      const x = i % N, z = Math.floor(i / N);
      // A moving bank can uncover a thin trace. The old stain carries
      // no second dose. Only the first channel controls edge coverage.
      this.pixels[i * 2] = Math.max(this.pixels[i * 2]! > 130 ? 107 : this.pixels[i * 2]!,
        Math.min(254, 280 * Math.sqrt(level)));
      this.pixels[i * 2 + 1] = Math.min(255, 116 * Math.sqrt(level));
      if (this.pixels[i * 2]! < 84) continue;
      x0 = Math.min(x0, x); x1 = Math.max(x1, x);
      z0 = Math.min(z0, z); z1 = Math.max(z1, z);
      if (level < 0.55 || level <= best || this.blocked[i]) continue;
      for (let k = 0; k < 4; k++) {
        const d = neighbours[k]!;
        if (this.blocked[i + d] !== lip) continue;
        this.outlet = i;
        this.outward.set(k < 2 ? d : 0, 0, k < 2 ? 0 : d / N);
        best = level;
        break;
      }
    }
    if (this.peer) this.bridge(this.peer);
    // A symmetric impact can have a ragged outline without moving the
    // contact point used for a subsequent impulse.
    if (Math.abs(x0 + x1 - 2 * mid) <= 3) {
      x1 = Math.max(x1, 2 * mid - x0);
      x0 = 2 * mid - x1;
    }
    if (Math.abs(z0 + z1 - 2 * mid) <= 3) {
      z1 = Math.max(z1, 2 * mid - z0);
      z0 = 2 * mid - z1;
    }
    this.x0 = x0 - 1;
    this.z1 = z1 + 1;
    this.width = (z1 - z0 + 3) * DX;
    this.length = (x1 - x0 + 3) * DX;
    this.center.copy(this.origin);
    this.center.x += (0.5 * (x0 + x1) - mid) * DX;
    this.center.z += (0.5 * (z0 + z1) - mid) * DX;
    this.radius = Math.hypot(this.width, this.length) * 0.5;
    return true;
  }

  /** Only the wet band at a real lip can leave. The owner validates the
   * receiver or allocates an airborne parcel before committing the debit. */
  offer(now: number): number {
    const i = this.outlet;
    if (i < 0 || now < this.drainAt || now - this.first > 3.4) return 0;
    this.edge.copy(this.origin);
    this.edge.x += (i % N - mid) * DX;
    this.edge.z += (Math.floor(i / N) - mid) * DX;
    const inward = -this.outward.x - N * this.outward.z;
    const side = inward === 1 || inward === -1 ? N : 1;
    let amount = 0;
    this.leaving.fill(0);
    for (const sign of [-1, 1]) for (let k = sign < 0 ? 0 : 1; k <= 3; k++) {
      const start = i + sign * k * side;
      if (this.blocked[start] !== 0 || this.blocked[start - inward] !== lip) break;
      for (let d = 0; d < 3; d++) {
        const j = start + inward * d;
        if (this.blocked[j]) break;
        const q = Math.max(0, this.h[j]! - cell * 0.15) * (0.82 - d * 0.22);
        amount += q;
        this.leaving[j] = q;
      }
    }
    return amount;
  }

  debit(now: number): void {
    for (let i = 0; i < count; i++) this.h[i] = this.h[i]! - this.leaving[i]!;
    this.drainAt = now + 0.32;
    this.changed = true;
    this.steps = Math.max(this.steps, 34);
  }

  get ink(): number {
    let sum = 0;
    for (const h of this.h) sum += h;
    return sum;
  }
}
