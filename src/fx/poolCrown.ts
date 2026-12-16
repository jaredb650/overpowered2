import { Vector3 } from 'three';
import { clamp, smoothstep } from '../core/math';
import { BED_SIZE, BED_STEP } from '../render/poolField';
import type { FxCore } from './core';
import type { LiquidFlights } from './liquidFlight';
import type { PoolBed } from './poolBed';
import type { FixedSurface } from './stains';

const RAYS = 16;
const radial = new Vector3(), low = new Vector3(), high = new Vector3(), axis = new Vector3(), flow = new Vector3();
const tau = 2 * Math.PI;

/** A single material front rising out of an already wet cell. The top
 * edge peels away. Two of its peaks can continue as surveyed droplets,
 * paid from the arrival before crediting the pool. */
export class PoolCrown {
  readonly rays = new Int16Array(RAYS);
  readonly centre = new Vector3();
  private readonly reach = new Float32Array(RAYS);
  private readonly height = new Float32Array(RAYS);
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
    return clear >= 4;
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
    if (age < 0 || age >= 0.186 || pairs < RAYS + 1) return pairs;
    const front = 0.23 + 0.77 * smoothstep(0, 0.12, age);
    const rise = Math.sin(Math.PI * age / 0.186);
    const opening = smoothstep(0.036, 0.185, age);
    axis.set(0, 1, 0).applyQuaternion(s.rotation);
    for (let i = 0; i <= RAYS; i++) {
      const j = i % RAYS;
      const angle = this.angle + j * tau / RAYS;
      radial.set(Math.cos(angle), 0, Math.sin(angle));
      const d = front * this.reach[j]!;
      low.copy(this.centre).addScaledVector(radial, d * 0.68).applyQuaternion(s.rotation).add(s.center);
      low.addScaledVector(axis, 0.001);
      high.copy(low).addScaledVector(axis, rise * this.height[j]!);
      high.addScaledVector(radial.applyQuaternion(s.rotation), d * 0.31);
      core.bloodHose.filmPair(low, high, axis, !i, 0.08 + i / RAYS * 0.77, opening,
        -1 - this.seed, this.reach[j]! ? 1 : 0, 1 - 0.54 * opening);
    }
    return pairs - RAYS - 1;
  }
}
