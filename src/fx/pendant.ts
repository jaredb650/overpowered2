import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { Gore10 } from '../core/gore10';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { HOPS, sizeOf, type Collider, type Inventory, type LiquidFlights, type Probe } from './liquidFlight';

const center = new Vector3(), rotation = new Quaternion(), local = new Vector3(), normal = new Vector3();
const point = new Vector3(), axis = new Vector3(), delta = new Vector3(), spread = new Vector3();
const a = new Vector3(), b = new Vector3(), across = new Vector3();
const UP = new Vector3(0, 1, 0);
const PAIRS = 13;

class Pendant {
  collider: Collider | null = null;
  readonly local = new Vector3();
  readonly normal = new Vector3();
  readonly root = new Vector3();
  readonly face = new Vector3();
  readonly speed = new Vector3();
  readonly lag = new Vector3();
  readonly kick = new Vector3();
  readonly tip = new Vector3();
  start = 0;
  last = 0;
  pinch = 0;
  until = 0;
  ink = 0;
  seed = 0;
  hops = 0;
  released = false;
  radius = 0;

  pose(now: number): void {
    const age = smoothstep(this.start, this.pinch, now);
    const r = this.radius = 0.15 * sizeOf(this.ink);
    // The contact patch is pinned. Weight pulls the bottom into a bulb,
    // leaving a thin thread just before separation.
    this.tip.copy(this.root).addScaledVector(this.face, r * (0.55 + 0.32 * age))
      .addScaledVector(UP, -r * (0.58 + age * 1.9 + age ** 5 * 1.85)).addScaledVector(this.lag, 0.45 + 0.55 * age);
    const d = delta.subVectors(this.tip, this.root).dot(this.face);
    if (d < r) this.tip.addScaledVector(this.face, r - d);
  }
}

/** Measured drops under ceilings and thin ledges. The first contact sets
 * the clock. Merging can hasten release but never extend life or range. */
export class HangingDrops {
  private readonly slots = Array.from({ length: 6 }, () => new Pendant());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };
  readonly stats = { live: 0, caught: 0, joined: 0, released: 0, forced: 0, clipped: 0 };

  constructor(private readonly core: FxCore, private readonly stock: Inventory,
    private readonly flights: LiquidFlights, private readonly takeProbe: Probe) {}

  catch(at: number, c: Collider, p: Vector3, n: Vector3, ink: number, seed: number, hops: number, until: number): boolean {
    if (!Gore10.hang || n.y > -0.62 || ink < 0.023 || hops >= HOPS || until - at < 0.32) return false;
    c.translation(center);
    c.rotation(rotation);
    rotation.invert();
    local.subVectors(p, center).applyQuaternion(rotation);
    normal.copy(n).applyQuaternion(rotation);
    let free: Pendant | undefined;
    for (const s of this.slots) {
      if (!s.collider) { free ??= s; continue; }
      if (s.collider !== c || normal.dot(s.normal) < 0.96 || s.released || at >= s.pinch ||
          Math.abs(delta.subVectors(local, s.local).dot(s.normal)) > 0.005 ||
          delta.lengthSq() > (0.021 + 0.21 * sizeOf(s.ink)) ** 2) continue;
      // Keep the first anchor. Interpolating contacts on a concave
      // collider can interpolate across a hole in the surface.
      s.ink += ink;
      s.until = Math.min(s.until, until);
      s.hops = Math.max(s.hops, hops);
      s.pinch = Math.min(s.pinch, at + this.wait(s), s.until - 0.14);
      this.stats.joined++;
      return true;
    }
    if (!free) return false;
    const s = free;
    s.collider = c;
    s.local.copy(local);
    s.normal.copy(normal);
    s.root.copy(p);
    s.face.copy(n);
    s.lag.setScalar(0);
    s.speed.setScalar(0);
    s.kick.setScalar(0);
    s.start = s.last = at;
    s.ink = ink;
    s.seed = seed;
    s.hops = hops;
    s.until = until;
    s.released = false;
    s.pinch = Math.min(at + this.wait(s), until - 0.14);
    s.pose(at);
    this.stats.live++;
    this.stats.caught++;
    return true;
  }

  private wait(s: Pendant): number {
    return 0.26 + 0.13 * s.seed + 0.37 / (1 + 8 * s.ink);
  }

  pressure(now: number, p: Vector3, dir: Vector3 | null, radius: number, strength: number): void {
    for (const s of this.slots) {
      if (!s.collider || now <= s.start || now >= s.pinch || now - s.last > 0.24) continue;
      spread.subVectors(s.tip, p);
      const d = spread.length();
      const power = Math.min(strength, 4) * (1 - d * d / (radius * radius));
      if (power < 0.55) continue;
      spread.normalize();
      if (d > 0.008 && (!this.takeProbe(5) || this.core.ctx.physics.raycastInto(p, spread, d - 0.004, CG.World, this.hit))) continue;
      if (dir) spread.multiplyScalar(0.36).addScaledVector(axis.copy(dir).normalize(), 0.72);
      // The support blocks the normal component of an incoming wave.
      s.kick.copy(spread).multiplyScalar(power);
      s.kick.addScaledVector(s.face, -Math.min(s.kick.dot(s.face), 0));
      s.pinch = now;
      this.stats.forced++;
    }
  }

  private follow(s: Pendant, now: number): boolean {
    const c = s.collider!;
    if (!c.isValid() || !c.isEnabled() || c.isSensor()) return false;
    c.translation(center);
    c.rotation(rotation);
    point.copy(s.local).applyQuaternion(rotation).add(center);
    s.face.copy(s.normal).applyQuaternion(rotation);
    delta.subVectors(point, s.root);
    const dt = now - s.last;
    if (delta.lengthSq() > 0.45 ** 2 || dt > 0.24) return false;
    if (dt > 0.00001) {
      // Track point velocity, including rotation about a hinge. Keep the
      // weight of the bulb behind a moving anchor until the neck parts.
      const k = Math.exp(-24 * dt);
      s.lag.multiplyScalar(k).addScaledVector(delta, -(1 - k) / (24 * dt)).clampLength(0, 0.058);
      s.speed.multiplyScalar(k).addScaledVector(delta, (1 - k) / dt).clampLength(0, 3);
      if (s.face.y > -0.47 || s.speed.lengthSq() > 2.25) s.pinch = Math.min(now, s.pinch);
      s.last = now;
    }
    s.root.copy(point);
    s.pose(now);
    return true;
  }

  private release(s: Pendant, now: number): void {
    if (!this.takeProbe()) return;
    // A second surface may have moved into the gap while the neck grew.
    // Start the sweep just short of that obstruction so it owns the hit.
    a.copy(s.root).addScaledVector(s.face, 0.002);
    axis.subVectors(s.tip, a);
    const len = axis.length();
    point.copy(s.tip);
    delta.copy(s.speed).add(s.kick).addScaledVector(s.face, 0.08).addScaledVector(UP, -0.36);
    const h = this.hit;
    if (len > 0.001 && this.core.ctx.physics.raycastInto(a, axis.normalize(), len, CG.World, h)) {
      point.copy(a).addScaledVector(axis, Math.max(0, h.distance - 0.001));
      delta.copy(axis).multiplyScalar(Math.max(0.4, delta.length()));
      this.stats.clipped++;
    }
    // A fixed anchor has a known sub-frame break time. A moving lip
    // has just been sampled, so launch at the pose we actually know.
    const at = s.speed.lengthSq() < 1e-8 && now - s.pinch <= 0.15 ? s.pinch : now;
    const split = !s.released && s.ink > 0.17 && !s.kick.lengthSq() && s.face.y < -0.62 && s.until - at > 0.48;
    const released = split ? s.ink * 0.69 : s.ink;
    if (!this.flights.release(at, point, delta, released, s.seed, 1.38, s.hops + 1, s.until, true)) return;
    this.stats.released++;
    s.ink -= released;
    if (!split) return;
    s.start = at;
    s.pinch = at + 0.17 + 0.09 * s.seed;
    s.released = true;
    s.seed = (s.seed + 0.47) % 1;
    s.lag.multiplyScalar(-0.28);
    s.pose(now);
  }

  sync(now: number, eye: Vector3, enabled: boolean, pairs: number): number {
    for (const s of this.slots) {
      if (!s.collider) continue;
      if (enabled && now < s.until && this.follow(s, now) && s.root.distanceToSquared(eye) < 64) {
        if (now >= s.pinch) this.release(s, now);
        if (s.ink) {
          if (pairs >= PAIRS) {
            this.draw(s, now, eye);
            pairs -= PAIRS;
          }
          continue;
        }
      }
      this.stock.lost += s.ink;
      s.ink = 0;
      s.collider = null;
      this.stats.live--;
    }
    return pairs;
  }

  private draw(s: Pendant, now: number, eye: Vector3): void {
    const age = smoothstep(s.start, s.pinch, now);
    const r = s.radius, length = axis.subVectors(s.tip, s.root).length();
    across.crossVectors(axis, point.subVectors(eye, s.tip));
    if (across.lengthSq() < 1e-8) across.set(1, 0, 0);
    across.normalize();
    const neck = (0.48 - 0.44 * age ** 3) * r;
    for (let i = 0; i < PAIRS; i++) {
      const u = i / (PAIRS - 1);
      const d = (length + r * 0.87) * u;
      point.copy(s.root).addScaledVector(axis, d / length);
      const bulb = Math.sqrt(clamp(1 - ((length - d) / (r * 1.16)) ** 2, 0, 1));
      const width = Math.max(neck + r * 1.14 * Math.exp(-d * 2.15 / r), r * bulb);
      a.copy(point).addScaledVector(across, -width);
      b.copy(point).addScaledVector(across, width);
      this.core.bloodHose.filmPair(a, b, across, !i, u + s.seed, -1, width, d / r, (length + r * 0.87 - d) / r);
    }
  }

  get ink(): number {
    let total = 0;
    for (const s of this.slots) total += s.ink;
    return total;
  }

  clear(): void {
    for (const s of this.slots) { s.collider = null; s.ink = 0; }
    const stats = this.stats;
    stats.live = stats.caught = stats.joined = stats.released = stats.forced = stats.clipped = 0;
  }
}
