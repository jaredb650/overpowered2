import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import { BED_SIZE, BED_STEP } from '../render/poolField';
import type { FxCore } from './core';
import type { LiquidFlights } from './liquidFlight';
import type { PoolBed } from './poolBed';
import type { FixedSurface } from './stains';

const N = 24, STEPS = 3 * N, PAIRS = 3 * (STEPS + 1), TAU = 2 * Math.PI;
const mid = (BED_SIZE - 1) / 2;
const p = new Vector3(), v = new Vector3(), normal = new Vector3(), axis = new Vector3();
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
    this.pending = now;
    this.local.copy(point);
    this.energy = clamp((speed - 1.1) / 6);
    this.radius = clamp(width, 0.058, 0.128) * (0.94 + 0.24 * this.energy);
    this.skew = Math.min(1, Math.hypot(tangent.x, tangent.z) / 3.7);
    this.seed = seed;
    this.angle = this.skew < 0.03 ? seed * TAU : Math.atan2(tangent.z, tangent.x);
  }

  displace(now: number, bed: PoolBed): boolean {
    if (!(now >= this.pending && now - this.pending <= 0.085)) return false;
    this.pending = -Infinity;
    const { angle, energy, skew, radius, local, outlets, moved } = this;
    this.amount = bed.indent(now, local, angle, skew, radius, energy, outlets, moved);
    if (!this.amount) return false;
    this.start = now;
    this.sent = this.drops = 0;
    for (let i = 0; i < N; i++) {
      const k = outlets[i]!;
      if (k < 0) {
        this.lift[i] = this.reach[i] = 0;
        continue;
      }
      const x = (k % BED_SIZE - mid) * BED_STEP + bed.origin.x - local.x;
      const z = (Math.floor(k / BED_SIZE) - mid) * BED_STEP + bed.origin.z - local.z;
      const reach = this.reach[i] = Math.hypot(x, z);
      const t = i * TAU / N;
      const depth = 0.6 * moved[i] + 0.2 * (moved[(i + 1) % N] + moved[(i + N - 1) % N]);
      const arc = 1 + skew * (0.58 * Math.cos(t) - 0.19 * Math.cos(2 * t));
      const tooth = Math.sin(t * 5 + this.seed * 13 + 0.91 * Math.sin(7 * t));
      this.lift[i] = Math.min(0.36, (0.067 + 0.178 * energy) * (0.91 + 0.31 * tooth) * arc *
        smoothstep(0.012, radius * 0.84, reach) * Math.min(1, Math.sqrt(depth * 24)));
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
      v.subVectors(p, this.local).normalize().multiplyScalar(0.42 + 0.69 * this.energy);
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

  draw(core: FxCore, s: FixedSurface, now: number, pairs: number): number {
    const age = now - this.start;
    if (age < 0 || age >= 0.254 || pairs < PAIRS) return pairs;
    const rise = Math.sin(Math.PI * Math.sqrt(age / 0.254));
    const open = smoothstep(0.066, 0.242, age);
    const expansion = 0.64 + 0.36 * smoothstep(0, 0.09, age);
    normal.set(0, 1, 0).applyQuaternion(s.rotation);
    center.copy(this.local).applyQuaternion(s.rotation).add(s.center).addScaledVector(normal, 0.0015);
    // Bind the base and the folded lip to the same surface as the field.
    // Break the strip at gaps instead of closing it through an obstacle.
    for (let band = 0; band < 3; band++) {
      let gap = true;
      for (let i = 0; i <= STEPS; i++) {
        const k = Math.floor(i / 3) % N, j = (k + 1) % N, t = (i % 3) / 3;
        if (!this.reach[k] || !this.reach[j]) { gap = true; continue; }
        const theta = this.angle + TAU * i / STEPS;
        const width = (this.reach[k] + (this.reach[j] - this.reach[k]) * t) * expansion;
        const crest = this.lift[k] + (this.lift[j] - this.lift[k]) * t;
        const ripple = Math.sin(13 * theta + 1.9 * Math.cos(5 * theta) + 28 * age);
        const h = rise * crest * (0.78 + 0.21 * ripple);
        radial.set(Math.cos(theta), 0, Math.sin(theta)).applyQuaternion(s.rotation);
        const lip = 0.90 + 0.10 * Math.cos(5 * theta + age * 50);
        const waist = width * (0.71 + 0.08 * ripple);
        const u = 0.115 + 0.74 * (1 - Math.abs(2 * i / STEPS - 1));
        if (band === 2) {
          const r = (0.0045 + 0.0025 * ripple) * (1 - open) * Math.min(1, h * 34);
          p.copy(center).addScaledVector(radial, width * lip).addScaledVector(normal, h);
          a.copy(p).addScaledVector(normal, r);
          b.copy(p).addScaledVector(normal, -r);
          core.bloodHose.filmPair(a, b, normal, gap, u, -1, Math.max(r, 1e-6), 1, 1);
        } else {
          a.copy(center).addScaledVector(radial, band ? waist : width).addScaledVector(normal, band ? 0.32 * h : 0);
          b.copy(center).addScaledVector(radial, band ? width * lip : waist).addScaledVector(normal, band ? h : 0.32 * h);
          core.bloodHose.filmPair(a, b, normal, gap, u, open * (band ? 1 : 0.67),
            -1 - this.seed, (1 - 0.9 * open) * Math.min(1, h * 48), 1 - 0.62 * open);
        }
        gap = false;
      }
    }
    return pairs - PAIRS;
  }
}
