import { Quaternion, Vector3 } from 'three';
import type { Rag } from '../gore/rag';
import { clamp, smoothstep } from '../core/math';
import { BED_SIZE, BED_STEP } from '../render/poolField';
import type { FxCore } from './core';
import type { LiquidFlights } from './liquidFlight';
import type { PoolBed } from './poolBed';
import type { FixedSurface } from './stains';

const N = 24, STEPS = 4 * N, PAIRS = 3 * (STEPS + 1), TAU = 2 * Math.PI;
const H = 1 / 120;

function arc(field: Float32Array, i: number, t: number): number {
  const u = 1 - t;
  return (field[(i + N - 1) % N] * u ** 3 + field[i] * (4 - 6 * t * t + 3 * t ** 3) +
    field[(i + 1) % N] * (4 - 6 * u * u + 3 * u ** 3) + field[(i + 2) % N] * t ** 3) / 6;
}
const mid = (BED_SIZE - 1) / 2;
const forward = new Float32Array(N), right = new Float32Array(N);
const inverse = new Quaternion(), rotation = new Quaternion();
const end = new Vector3(), pose = new Vector3();
const p = new Vector3(), v = new Vector3(), normal = new Vector3(), axis = new Vector3();
const side = new Vector3(), eye = new Vector3();
const a = new Vector3(), b = new Vector3(), center = new Vector3(), radial = new Vector3();

/** A loaded body displaces the liquid already under it. The receiving
 * surface owns the front. Only material accepted by the flight pool can
 * separate from it, and only at a surveyed outlet. */
export class PoolWake {
  readonly local = new Vector3();
  private readonly outlets = new Int16Array(N);
  private readonly moved = new Float64Array(N);
  private readonly reach = new Float32Array(N);
  private readonly lift = new Float32Array(N);
  private readonly span = new Float32Array(N);
  private readonly clearance = new Float32Array(N);
  private readonly cover = new Float32Array(N);
  private readonly speed = new Float32Array(N);
  private readonly height = new Float32Array(N);
  private readonly outward = new Float32Array(N);
  private readonly pull = new Float32Array(N);
  private elapsed = 0;
  energy = 0;
  private radius = 0;
  private angle = 0;
  skew = 0;
  private seed = 0;
  pending = -Infinity;
  start = -Infinity;
  amount = 0;
  sent = 0;
  drops = 0;

  clear(): void {
    this.start = this.pending = -Infinity;
  }

  load(now: number, point: Vector3, tangent: Vector3, speed: number, width: number, seed: number): void {
    this.cover.fill(0);
    this.pending = now;
    this.local.copy(point);
    this.energy = clamp((speed - 1.1) / 6);
    this.radius = clamp(width, 0.058, 0.128) * (0.94 + 0.24 * this.energy);
    this.skew = Math.min(1, Math.hypot(tangent.x, tangent.z) / 3.7);
    this.seed = seed;
    this.angle = this.skew < 0.03 ? seed * TAU : Math.atan2(tangent.z, tangent.x);
  }

  /** Project only low portions of the nearby collision capsules. The
   * silhouette is sampled on the contact tick. No borrowed body, bone
   * or collider survives into the next frame. */
  footprint(body: Rag, support: FixedSurface): void {
    inverse.copy(support.rotation).invert();
    for (let k = 0; k < N; k++) {
      const t = k * TAU / N + this.angle;
      forward[k] = Math.cos(t);
      right[k] = Math.sin(t);
    }
    const limit = Math.min(body.boneOrder.length, 24);
    for (let i = 0; i < limit; i++) {
      const bone = body.boneOrder[i]!;
      const part = body.partFor(bone);
      p.copy(part.p).sub(support.center).applyQuaternion(inverse).sub(this.local);
      if (p.lengthSq() > 0.72 ** 2) continue;
      const c = body.contactShape(bone);
      if (!c) continue;
      const radius = c.radius(), half = c.halfHeight();
      c.translation(pose);
      pose.sub(support.center).applyQuaternion(inverse).sub(this.local);
      c.rotation(rotation);
      end.set(0, half, 0).applyQuaternion(rotation).applyQuaternion(inverse);
      if (pose.y - Math.abs(end.y) > radius + 0.09) continue;
      for (let j = -2; j <= 2; j++) {
        p.copy(pose).addScaledVector(end, j * 0.5);
        const height = Math.max(0, p.y - 0.092);
        const r2 = (radius + 0.018) ** 2 - height ** 2;
        if (r2 <= 0) continue;
        for (let k = 0; k < N; k++) {
          const d = p.x * forward[k] + p.z * right[k];
          const t = r2 - (p.x * p.x + p.z * p.z - d * d);
          if (t <= 0) continue;
          const span = Math.sqrt(t);
          if (d - span > 0.26) continue;
          this.cover[k] = Math.max(this.cover[k], d + span);
        }
      }
    }
  }

  displace(now: number, bed: PoolBed): boolean {
    if (!(now >= this.pending && now - this.pending <= 0.085)) return false;
    this.pending = -Infinity;
    const { angle, energy, skew, radius, local, outlets, moved } = this;
    this.amount = bed.indent(now, local, angle, skew, radius, energy, outlets, moved);
    if (!this.amount) return false;
    this.start = now;
    this.sent = this.drops = this.elapsed = 0;
    this.height.fill(0);
    this.speed.fill(0);
    this.span.fill(0);
    for (let i = 0; i < N; i++) {
      const k = outlets[i]!;
      if (k < 0) {
        this.lift[i] = this.reach[i] = this.clearance[i] = this.outward[i] = 0;
        continue;
      }
      const x = (k % BED_SIZE - mid) * BED_STEP + bed.origin.x - local.x;
      const z = (Math.floor(k / BED_SIZE) - mid) * BED_STEP + bed.origin.z - local.z;
      const reach = this.reach[i] = Math.hypot(x, z);
      const t = i * TAU / N;
      const far = bed.impactPath(local, Math.cos(t + angle), Math.sin(t + angle), BED_SIZE);
      const dz = Math.round(far / BED_SIZE);
      this.clearance[i] = Math.max(reach, Math.hypot(dz, far - dz * BED_SIZE) * BED_STEP);
      const exit = this.cover[i];
      if (exit > this.clearance[i] - 0.01) {
        this.lift[i] = this.reach[i] = this.outward[i] = 0;
        continue;
      }
      this.reach[i] = Math.max(exit, reach);
      this.span[i] = Math.max(exit, reach * 0.68);
      const depth = 0.6 * moved[i] + 0.2 * (moved[(i + 1) % N] + moved[(i + N - 1) % N]);
      const arc = 1 + skew * (0.58 * Math.cos(t) - 0.19 * Math.cos(2 * t));
      const tooth = Math.sin(t * 5 + this.seed * 13 + 0.91 * Math.sin(7 * t));
      const charge = smoothstep(0.012, radius * 0.84, reach) * Math.min(1, Math.sqrt(depth * 24));
      const surge = 1 + Math.min(0.49, exit * 2.4);
      const peak = this.lift[i] = Math.min(0.29, surge * (0.055 + 0.112 * energy) * (0.86 + 0.39 * tooth) * arc * charge);
      this.speed[i] = Math.sqrt(2 * 17 * peak);
      this.outward[i] = (0.61 + energy * 1.64) * (0.88 + 0.12 * tooth) * Math.sqrt(arc) * Math.sqrt(charge);
    }
    return true;
  }

  peel(now: number, bed: PoolBed, s: FixedSurface, flights: LiquidFlights, hops: number, until: number): void {
    if (until - now < 0.52) return;
    normal.set(0, 1, 0).applyQuaternion(s.rotation);
    for (let quadrant = 0; quadrant < 3; quadrant++) {
      let best = -1, score = 0;
      for (let j = 0; j < 8; j++) {
        const k = (N + quadrant * 8 - 4 + j) % N;
        const x = this.moved[k]! * this.lift[k]!;
        if (x > score) { score = x; best = k; }
      }
      if (best < 0 || this.lift[best]! < 0.028) continue;
      const ink = Math.min(0.055, this.moved[best]! * (0.38 + 0.32 * this.energy));
      if (ink < 0.010) continue;
      const i = this.outlets[best]!;
      p.copy(bed.origin);
      p.x += (i % BED_SIZE - mid) * BED_STEP;
      p.z += (Math.floor(i / BED_SIZE) - mid) * BED_STEP;
      v.subVectors(p, this.local);
      const distance = v.length();
      v.normalize();
      if (distance < this.cover[best]!) p.copy(this.local).addScaledVector(v, this.cover[best]!);
      v.multiplyScalar(0.42 + 0.69 * this.energy);
      axis.set(Math.cos(this.angle), 0, Math.sin(this.angle));
      v.addScaledVector(axis, this.skew * 0.79);
      v.y = 0.73 + 7 * this.lift[best]!;
      v.applyQuaternion(s.rotation);
      p.applyQuaternion(s.rotation).add(s.center).addScaledVector(normal, 0.004);
      if (!flights.shed(now, p, v, ink, (this.seed + best / N) % 1, hops + 1, Math.min(until, now + 1.5))) break;
      bed.peel(i, ink);
      this.sent += ink;
      this.drops++;
    }
  }

  // Move the lip in material time. Neighbours share their vertical
  // momentum by equal and opposite impulses. A dry wedge breaks the link.
  private advance(age: number): void {
    const { reach, height, speed, outward, span, clearance, pull } = this;
    while (this.elapsed + H * 0.5 <= age) {
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        pull[i] = reach[i] && reach[j] ? H * (48 * (height[j] - height[i]) + 2.8 * (speed[j] - speed[i])) : 0;
      }
      for (let i = 0; i < N; i++) {
        if (!reach[i]) continue;
        speed[i] += pull[i] - pull[(i + N - 1) % N] - H * 17;
        height[i] = Math.max(0, height[i] + speed[i] * H);
        outward[i] *= 1 - 4.8 * H;
        const next = span[i] + H * outward[i];
        if (next > clearance[i]) outward[i] *= -0.28;
        span[i] = Math.min(next, clearance[i]);
      }
      this.elapsed += H;
    }
  }

  /** Small beads at the fold are part of the visible lip. They fade
   * before returning and never book another wet mark. */
  private beads(core: FxCore, s: FixedSurface, age: number, pairs: number): number {
    if (age < 0.026 || age > 0.24 || pairs < 5) return pairs;
    eye.setFromMatrixPosition(core.ctx.render.camera.matrixWorld);
    for (let k = 0; k < N && pairs >= 5; k++) {
      const radius = this.reach[k], crest = this.lift[k];
      if (crest < 0.044) continue;
      const theta = this.angle + TAU * k / N;
      const salt = Math.sin(theta * 13 + this.seed * 9);
      const time = age - 0.043 - salt * 0.016;
      if (time < 0) continue;
      const speed = Math.sqrt(34 * crest) * (1.22 + 0.18 * salt);
      const h = time * (speed - 8.5 * time) + crest * 0.27;
      const thick = (0.0029 + 0.0035 * this.energy + 0.00193 * salt) * smoothstep(0, 0.02, time) *
        (1 - smoothstep(0.12, 0.195, time)) * smoothstep(0.003, 0.032, h);
      if (thick < 0.0006) continue;
      radial.set(Math.cos(theta), 0, Math.sin(theta)).applyQuaternion(s.rotation);
      const distance = Math.min(this.clearance[k], radius * 0.92 + (1.21 + 0.42 * salt) * time);
      p.copy(center).addScaledVector(radial, distance).addScaledVector(normal, h);
      v.copy(radial).multiplyScalar(1.09 + salt * 0.26).addScaledVector(normal, speed - 17 * time).normalize();
      side.subVectors(eye, p).cross(v);
      if (side.lengthSq() < 1e-7) continue;
      side.normalize();
      const length = thick * (1.29 + 0.7 * Math.cos(27 * time));
      for (let i = 0; i <= 4; i++) {
        const u = 0.25 * i, r = thick * (0.7 + 0.30 * Math.cos(3.4 * (u - 0.43)));
        a.copy(p).addScaledVector(v, length * (1 - 2 * u)).addScaledVector(side, -r);
        b.copy(a).addScaledVector(side, 2 * r);
        core.bloodHose.filmPair(a, b, side, !i, u + this.seed, -1, r, 2 * u, 2 - 2 * u);
      }
      pairs -= 5;
    }
    return pairs;
  }

  draw(core: FxCore, s: FixedSurface, now: number, pairs: number): number {
    const age = now - this.start;
    if (age < 0 || age >= 0.254 || pairs < PAIRS) return pairs;
    this.advance(age);
    const open = smoothstep(0.035, 0.19, age);
    normal.set(0, 1, 0).applyQuaternion(s.rotation);
    center.copy(this.local).applyQuaternion(s.rotation).add(s.center).addScaledVector(normal, 0.0015);
    // Bind the foot and the rolling edge to the real receiving surface.
    // Break the strip at gaps instead of closing it through an obstacle.
    for (let band = 0; band < 3; band++) {
      let gap = true;
      for (let i = 0; i <= STEPS; i++) {
        const k = Math.floor(i / 4) % N, j = (k + 1) % N, t = (i % 4) / 4;
        if (!this.reach[k] || !this.reach[j]) { gap = true; continue; }
        const theta = this.angle + TAU * i / STEPS;
        const base = arc(this.reach, k, t);
        const width = Math.min(arc(this.span, k, t), arc(this.clearance, k, t));
        const crest = arc(this.height, k, t);
        const ripple = Math.sin(11 * theta + 0.87 * Math.cos(3 * theta) + 17 * age);
        const h = crest * (0.86 + 0.14 * ripple);
        if (h < 0.001) { gap = true; continue; }
        radial.set(Math.cos(theta), 0, Math.sin(theta)).applyQuaternion(s.rotation);
        const waist = 0.78 * base + 0.22 * width;
        const u = 0.19 + 0.49 * (1 - Math.abs(2 * i / STEPS - 1));
        if (band === 2) {
          const pinch = smoothstep(0.15 + 0.11 * ripple, 0.47 + 0.18 * ripple, open);
          const r = (0.0057 + 0.0024 * ripple) * (1 - pinch) * Math.min(1, h * 34);
          if (r < 0.00045) { gap = true; continue; }
          p.copy(center).addScaledVector(radial, width).addScaledVector(normal, h);
          a.copy(p).addScaledVector(normal, r);
          b.copy(p).addScaledVector(normal, -r);
          core.bloodHose.filmPair(a, b, normal, gap, u, -1, Math.max(1e-6, r), 1, 1);
        } else {
          a.copy(center).addScaledVector(radial, band ? waist : base * 0.82).addScaledVector(normal, band ? 0.49 * h : 0);
          b.copy(center).addScaledVector(radial, band ? width : waist).addScaledVector(normal, band ? h : 0.49 * h);
          side.subVectors(b, a).normalize();
          const strain = smoothstep(0.02, 0.142, width - base);
          core.bloodHose.filmPair(a, b, side, gap, u, (open + strain * 0.24) * (band ? 1 : 0.65),
            -1 - this.seed, (1 - 0.9 * open) * Math.min(1, h * 48), 1 - 0.59 * open - 0.31 * strain);
        }
        gap = false;
      }
    }
    return this.beads(core, s, age, pairs - PAIRS);
  }
}
