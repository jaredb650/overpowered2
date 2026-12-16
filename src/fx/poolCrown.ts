import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import { BED_SIZE, BED_STEP } from '../render/poolField';
import type { FxCore } from './core';
import type { LiquidFlights } from './liquidFlight';
import type { PoolBed } from './poolBed';
import type { FixedSurface } from './stains';

const RAYS = 16, SEGMENTS = RAYS * 3, PAIRS = 3 * (SEGMENTS + 1);
const radial = new Vector3(), low = new Vector3(), high = new Vector3(), axis = new Vector3(), flow = new Vector3();
const tau = 2 * Math.PI;

// Smooth periodic interpolation between surveyed spokes. The convex
// weights bound the rise by its neighbours even at an isolated peak.
function arc(values: Float32Array, j: number, t: number): number {
  const a = values[(j + RAYS - 1) % RAYS]!, b = values[j]!;
  const c = values[(j + 1) % RAYS]!, d = values[(j + 2) % RAYS]!;
  const u = 1 - t;
  return (u ** 3 * a + (4 - 6 * t ** 2 + 3 * t ** 3) * b +
    (4 - 6 * u ** 2 + 3 * u ** 3) * c + t ** 3 * d) / 6;
}

/** A single material front rising out of an already wet cell. The top
 * edge peels away. Two of its peaks can continue as surveyed droplets,
 * paid from the arrival before crediting the pool. */
export class PoolCrown {
  readonly rays = new Int16Array(RAYS);
  readonly centre = new Vector3();
  private readonly reach = new Float32Array(RAYS);
  private readonly height = new Float32Array(RAYS);
  private readonly radial = new Float32Array(SEGMENTS);
  private readonly liftAt = new Float32Array(SEGMENTS);
  private angle = 0;
  private seed = 0;
  start = -Infinity;

  admit(bed: PoolBed, p: Vector3, energy: number, seed: number): boolean {
    let clear = 0;
    this.centre.copy(p);
    this.seed = seed;
    this.angle = seed * tau;
    const steps = 2 + Math.round(energy * 2);
    for (let i = 0; i < RAYS; i++) {
      const angle = this.angle + i * tau / RAYS;
      const offset = this.rays[i] = bed.impactPath(p, Math.cos(angle), Math.sin(angle), steps);
      const z = Math.round(offset / BED_SIZE);
      const distance = Math.hypot(z, offset - z * BED_SIZE);
      this.reach[i] = BED_STEP * distance;
      const spike = 0.5 + 0.5 * Math.sin(7 * angle + 0.83 * Math.sin(4 * angle));
      this.height[i] = clamp(distance / steps) * (0.035 + energy * (0.038 + 0.091 * spike ** 3));
      if (distance >= 1.8) clear++;
    }
    if (clear < 4) return false;
    for (let i = 0; i < SEGMENTS; i++) {
      const j = Math.floor(i / 3), t = i / 3 - j;
      const shape = arc(this.height, j, t);
      const clear = Math.min(this.reach[Math.round(i / 3) % RAYS]!, arc(this.reach, j, t));
      this.radial[i] = clear;
      this.liftAt[i] = clear > 0 ? shape : 0;
    }
    return true;
  }

  lift(flights: LiquidFlights, support: FixedSurface, now: number, ink: number, energy: number, hops: number, until: number): number {
    this.start = now;
    let sent = 0;
    const share = Math.min(0.055, ink * (0.12 + energy * 0.09));
    if (share < 0.012 || until - now < 0.36) return 0;
    low.copy(this.centre).applyQuaternion(support.rotation).add(support.center);
    axis.set(0, 1, 0).applyQuaternion(support.rotation);
    low.addScaledVector(axis, 0.005);
    for (let i = 0; i < RAYS; i += RAYS / 2) {
      let peak = i;
      for (let j = i + 1; j < i + RAYS / 2; j++) if (this.height[j]! > this.height[peak]!) peak = j;
      if (this.reach[peak]! < 0.03) continue;
      const angle = this.angle + peak * tau / RAYS;
      flow.set(Math.cos(angle), 0, Math.sin(angle)).multiplyScalar(this.reach[peak]! * 12);
      flow.y = 0.65 + 10 * this.height[peak]!;
      flow.applyQuaternion(support.rotation);
      if (!flights.release(now, low, flow, share, (this.seed + peak / RAYS) % 1, 1.55, hops + 1, until)) break;
      sent += share;
    }
    return sent;
  }

  draw(core: FxCore, s: FixedSurface, now: number, pairs: number): number {
    const age = now - this.start;
    if (age < 0 || age >= 0.186 || pairs < PAIRS) return pairs;
    const front = 0.33 + 0.67 * smoothstep(0, 0.10, age);
    const rise = Math.sin(Math.PI * age / 0.186);
    const opening = smoothstep(0.058, 0.185, age);
    const gather = smoothstep(0.06, 0.13, age);
    axis.set(0, 1, 0).applyQuaternion(s.rotation);
    // A flared base, rolled shoulder and round, thinning lip. Reuse the
    // same geometry budget as airborne sheets. Under load, omit the rim.
    for (let band = 0; band < 3; ++band) for (let i = 0; i <= SEGMENTS; i++) {
      const j = i % SEGMENTS;
      const angle = this.angle + j * tau / SEGMENTS;
      radial.set(Math.cos(angle), 0, Math.sin(angle));
      const d = front * this.radial[j]!;
      const wave = Math.sin(5 * angle + this.seed * 9 + age * 34);
      const swell = Math.sin(angle * 3 - 19 * age);
      const spread = d * (0.53 + 0.07 * wave + 0.21 * gather);
      const h = rise * this.liftAt[j]! * (0.51 + 0.13 * wave + 0.12 * swell);
      low.copy(this.centre).applyQuaternion(s.rotation).add(s.center).addScaledVector(axis, 0.001);
      radial.applyQuaternion(s.rotation);
      high.copy(low);
      if (band === 0) low.addScaledVector(radial, spread * 1.45);
      else if (band === 1) low.addScaledVector(radial, spread).addScaledVector(axis, h * 0.37);
      else low.addScaledVector(radial, d).addScaledVector(axis, h);
      const u = 0.17 + 0.56 * (1 - Math.abs(2 * i / SEGMENTS - 1));
      if (band === 2) {
        const r = d ? (0.0038 + 0.002 * wave + 0.001 * swell) * rise * (1 - opening) : 0;
        high.copy(low).addScaledVector(axis, r);
        low.addScaledVector(axis, -r);
        core.bloodHose.filmPair(low, high, axis, !i, u, -1, Math.max(1e-6, r), 1, 1);
      } else {
        high.addScaledVector(radial, band ? d : spread).addScaledVector(axis, band ? h : h * 0.37);
        core.bloodHose.filmPair(low, high, axis, !i, u, opening * (band ? 1 : 0.69),
          -1 - this.seed, d ? 1 - opening * 0.86 : 0, 1 - 0.54 * opening);
      }
    }
    return pairs - PAIRS;
  }
}
