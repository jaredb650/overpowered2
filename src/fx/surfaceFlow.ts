import { Quaternion, Vector3 } from 'three';
import { CG, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Gore5 } from '../core/gore5';
import { clamp, smoothstep } from '../core/math';
import type { FxCore } from './core';
import { BLOOD_TONE } from './palette';
import { FixedSurface } from './stains';

const DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0);
const PAIRS = 16, HANG = 5, DRAG = 5.6;
const inverse = new Quaternion(), rotation = new Quaternion(), up = new Vector3();
const pos = new Vector3(), dir = new Vector3(), normal = new Vector3(), side = new Vector3();
const probe = new Vector3(), hitPos = new Vector3(), impulse = new Vector3(), half = new Vector3();
const center = new Vector3(), left = new Vector3(), right = new Vector3(), eye = new Vector3();
type Collider = NonNullable<RayHit['collider']>;

function reach(x: number, z: number, dx: number, dz: number, h: Vector3): number {
  const tx = Math.abs(dx) < 1e-6 ? Infinity : (Math.sign(dx) * h.x - x) / dx;
  const tz = Math.abs(dz) < 1e-6 ? Infinity : (Math.sign(dz) * h.z - z) / dz;
  return Math.max(0, Math.min(tx, tz));
}

/** One mobile lobe and its thinning wake, measured on the top of a box. */
class Flow {
  readonly support = new FixedSurface();
  readonly half = new Vector3();
  // While falling these hold the world-space target and its normal.
  readonly origin = new Vector3();
  readonly along = new Vector3();
  start = 0;
  until = 0;
  stop = 0;
  end = 0;
  length = 0;
  speed = 0;
  gravity = 0;
  size = 0;
  initialRadius = 0;
  seed = 0;
  lipChecked = false;
  loose = false;
  inlet = 0;
  back = 0;
  front = 0;
  edge = false;
  carried = false;
  crossed = false;
  falling = false;

  // Linear drag with the component of gravity along the run. The clock
  // advances analytically so the edge is reached between frames too.
  travel(age: number): number {
    const f = (1 - Math.exp(-DRAG * age)) / DRAG;
    return this.speed * f + this.gravity * (age - f) / DRAG;
  }

  velocity(age: number): number {
    const e = Math.exp(-DRAG * age);
    return this.speed * e + this.gravity * (1 - e) / DRAG;
  }

  /** Part of the incoming volume is left in the trail. The remainder
   * determines the size of a merged head, an escaping drop or a pickup. */
  mobile(d: number): number {
    return this.size ** 3 * Math.max(0.25, 0.88 - 1.15 * d);
  }

  radius(now: number, d: number): number {
    const spread = smoothstep(0, 0.135, now - this.start);
    const gather = smoothstep(this.stop, this.end, now);
    const peak = Math.cbrt(this.mobile(d)) * (this.edge ? 0.243 - 0.087 * gather : 0.276);
    return this.initialRadius + (peak - this.initialRadius) * spread;
  }

  pose(): void {
    const { rotation, center } = this.support;
    pos.copy(this.origin).applyQuaternion(rotation).add(center);
    dir.copy(this.along).applyQuaternion(rotation);
    normal.copy(UP).applyQuaternion(rotation);
    side.crossVectors(normal, dir);
  }
}

/** Small close-range sheet landings. Each can cross one seam or spill
 * once, never enter the stain queue again or replenish a primary pool. */
export class SurfaceFlow {
  readonly stats = { live: 0, started: 0, merged: 0, carried: 0, crossed: 0, drips: 0, settled: 0 };
  private readonly slots = Array.from({ length: 6 }, () => new Flow());
  private readonly hit: RayHit = { point: new Vector3(), normal: new Vector3(), distance: 0, surface: 'concrete', collider: null };

  constructor(private readonly core: FxCore, private readonly takeProbe: (limit?: number) => boolean,
    private readonly deposit: (now: number, p: Vector3, n: Vector3, size: number) => void) {}

  private top(c: Collider, n: Vector3): boolean {
    if (c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid || !c.halfExtents(half)) return false;
    c.rotation(rotation);
    return up.copy(UP).applyQuaternion(rotation).dot(n) > 0.999;
  }

  feed(at: number, p: Vector3, n: Vector3, v: Vector3, size: number, seed: number, c: Collider, fromWall = false): boolean {
    if (!Gore5.liquid || n.y < 0.6 || !this.top(c, n)) return false;
    impulse.copy(v).projectOnPlane(n).multiplyScalar(0.32).clampLength(0, 1.15);
    // A gentle landing on a level floor stays a single quiet spot.
    if (n.y > 0.997 && v.dot(n) > -1.25 && impulse.lengthSq() < 0.14) return false;
    let free: Flow | undefined;
    for (const r of this.slots) {
      if (!r.support.collider) {
        free ??= r;
        continue;
      }
      if (r.falling || r.support.collider !== c || at < r.start || at >= r.end || !r.support.valid()) continue;
      r.pose();
      const age = Math.min(at, r.stop) - r.start;
      const d = Math.min(r.length, r.travel(age));
      hitPos.copy(pos).addScaledVector(dir, d);
      if (hitPos.distanceToSquared(p) > ((size + r.size) * 0.18) ** 2) continue;
      if (!this.takeProbe(fromWall ? undefined : 2)) return false;
      const old = r.mobile(d), incoming = size ** 3, share = incoming / (incoming + old);
      impulse.multiplyScalar(share).addScaledVector(dir, r.velocity(age) * (1 - share));
      hitPos.lerp(p, share);
      if (d > r.size * 0.25) this.wake(r, d);
      this.plan(r, at, hitPos, n, Math.cbrt(incoming + old), c, r.radius(at, d));
      this.stats.merged++;
      return true;
    }
    if (!free || !this.takeProbe(fromWall ? undefined : 2)) return false;
    free.carried = free.crossed = free.falling = false;
    free.seed = seed;
    free.inlet = fromWall ? size / 11 : 0;
    free.until = at + 1.8;
    this.plan(free, at, p, n, size, c);
    this.stats.live++;
    this.stats.started++;
    return true;
  }

  private plan(r: Flow, at: number, p: Vector3, n: Vector3, size: number, c: Collider, radius = size * 0.085): void {
    r.support.hold(c);
    r.half.copy(half);
    r.start = at;
    r.initialRadius = radius;
    r.lipChecked = r.loose = false;
    r.size = Math.min(0.245, size);
    // Shallow slopes retain the impact direction. On a steeper pitch
    // the projected weight of the liquid turns the run downhill.
    dir.copy(DOWN).projectOnPlane(n).multiplyScalar(3.6).add(impulse);
    if (dir.lengthSq() < 1e-8) dir.set(1, 0, 0).projectOnPlane(n);
    dir.normalize();
    r.speed = Math.max(0, dir.dot(impulse));
    r.gravity = -9.81 * dir.y;
    inverse.copy(r.support.rotation).invert();
    const a = r.origin.subVectors(p, r.support.center).applyQuaternion(inverse);
    a.y = half.y;
    const u = r.along.copy(dir).applyQuaternion(inverse);
    u.y = 0;
    u.normalize();
    r.back = reach(a.x, a.z, -u.x, -u.z, half);
    r.front = reach(a.x, a.z, u.x, u.z, half);

    // A low ray along the actual face catches raised seams and curbs.
    const duration = clamp(0.26 + 2.4 * r.size, 0.3, 0.82);
    // Uphill momentum can carry a glancing landing only until it stalls.
    const stall = r.gravity < 0 ? Math.log1p(-r.speed * DRAG / r.gravity) / DRAG : Infinity;
    const limit = Math.min(duration, stall, Math.max(0, r.until - at - 0.14));
    const target = Math.min(0.5, r.travel(limit));
    r.edge = r.front <= target;
    probe.copy(p).addScaledVector(n, 0.008);
    if (this.core.ctx.physics.raycastInto(probe, dir, Math.min(r.front, target) + 0.014, CG.World, this.hit)) {
      r.front = Math.min(r.front, Math.max(0, this.hit.distance - 0.006));
      r.edge = false;
    }
    r.length = Math.min(r.front, target);
    let lo = 0, hi = limit;
    if (r.length < r.travel(limit)) {
      for (let i = 0; i < 13; ++i) {
        const mid = (lo + hi) * 0.5;
        if (r.travel(mid) < r.length) lo = mid;
        else hi = mid;
      }
    }
    r.stop = at + hi;
    r.end = Math.min(r.until, r.stop + 0.10 + 0.04 * r.seed);
  }

  /** Translation and yaw carry the whole wet patch. A floor which tips
   * out from under the fluid can no longer support its predicted path. */
  private follow(r: Flow): boolean {
    const s = r.support, c = s.collider!;
    if (!c.isValid() || !c.isEnabled() || c.shapeType() !== this.core.ctx.physics.R.ShapeType.Cuboid ||
        !c.halfExtents(half) || !r.half.equals(half)) return false;
    c.translation(center);
    c.rotation(rotation);
    if (s.center.equals(center) && s.rotation.equals(rotation)) return true;
    inverse.copy(s.rotation).invert().premultiply(rotation);
    if (Math.abs(inverse.x) + Math.abs(inverse.z) > 0.001) return false;
    s.center.copy(center);
    s.rotation.copy(rotation);
    if (!r.carried) this.stats.carried++;
    r.carried = true;
    return true;
  }

  private wake(r: Flow, d: number): void {
    if (r.carried || d < 0.021) return;
    // The wall probe is a bead radius out from the face. Include that
    // footprint so the two trails meet exactly at the corner.
    const back = Math.min(r.back, r.inlet / normal.y);
    probe.copy(pos).addScaledVector(dir, -back);
    this.core.ctx.render.decals.runoff?.(probe, normal, d + back, r.size * 0.18, r.seed, dir);
  }

  /** The lip is probed when the bead gets there, not at the initial
   * impact. A flush second panel receives the remainder without a fall. */
  private cross(r: Flow, size: number): boolean {
    if (r.crossed || !r.edge || !this.takeProbe()) return false;
    const h = this.hit;
    probe.copy(hitPos).addScaledVector(dir, 0.012);
    probe.y = hitPos.y + 0.018;
    if (!this.core.ctx.physics.raycastInto(probe, DOWN, 2.818, CG.World, h)) return false;
    const c = h.collider, body = c?.parent();
    if (!c || c === r.support.collider || (body && !body.isFixed()) || h.normal.y < 0.6) return false;
    const fall = hitPos.y - h.point.y;
    if (fall < -0.002) return false;
    if (fall < 0.035) {
      if (!this.top(c, h.normal) || !this.takeProbe()) return false;
      r.carried = false;
      r.inlet = 0;
      r.crossed = true;
      impulse.copy(dir).multiplyScalar(r.velocity(r.stop - r.start)).projectOnPlane(h.normal);
      this.plan(r, r.end, h.point, h.normal, size, c);
      this.stats.crossed++;
      return true;
    }
    if (h.normal.y < 0.995) return false;
    const hang = size * 0.135;
    const l = this.core.blood.begin(r.end, h.point.y, null, BLOOD_TONE.wound).add(
      h.point.x, hitPos.y - hang, h.point.z, 0, -0.18, 0, size * 0.073, 0.045, 1.45, 0, 0.95, 0.26 + 0.22 * r.seed,
    );
    r.support.hold(c);
    r.origin.copy(h.point);
    r.along.copy(h.normal);
    r.length = fall - hang;
    r.size = size;
    r.end += l.time;
    r.falling = true;
    this.stats.drips++;
    return true;
  }

  private touchDown(r: Flow, now: number): boolean {
    const h = this.hit;
    probe.copy(r.origin);
    probe.y += r.length;
    if (now - r.end > 0.24 || !this.takeProbe() ||
        !this.core.ctx.physics.raycastInto(probe, DOWN, r.length + 0.01, CG.World, h) ||
        h.collider !== r.support.collider || Math.abs(h.distance - r.length) >= 0.005) return false;
    if (!this.top(r.support.collider!, h.normal)) {
      this.settle(now, r.origin, r.along, r.size, r.seed);
      return false;
    }
    // Compression on the lower face spreads the last drop once. Keep
    // its support live through the spread and suppress further spills.
    r.falling = r.carried = false;
    r.crossed = true;
    r.until = r.end + 0.26;
    r.start = r.end;
    r.stop = r.end + 0.14;
    r.end = r.until;
    r.initialRadius = r.size * 0.073;
    r.edge = r.loose = false;
    r.inlet = r.speed = r.gravity = r.length = 0;
    r.half.copy(half);
    inverse.copy(r.support.rotation).invert();
    const a = r.origin.subVectors(h.point, r.support.center).applyQuaternion(inverse);
    r.along.set(1, 0, 0);
    r.front = half.x - a.x;
    r.back = half.x + a.x;
    return true;
  }

  /** Pairs submitted, or -1 when the slot can be released. A crossing
   * consumes its one handoff before advancing the same clock again. */
  private advance(r: Flow, now: number, pairs: number): number {
    if (r.falling) {
      if (!r.support.valid() || eye.distanceToSquared(r.origin) > 64) return -1;
      if (now < r.end) return 0;
      if (!this.touchDown(r, now)) return -1;
    }
    if (!this.follow(r)) return -1;
    r.pose();
    if (eye.distanceToSquared(pos) > 64) return -1;
    if (now < r.end) {
      if (pairs < PAIRS) return 0;
      // Probe once during the gather. A flush neighbour keeps the
      // tongue on the surface. Release still rechecks the full fall.
      if (r.edge && !r.crossed && !r.lipChecked && now >= r.stop && this.takeProbe()) {
        probe.copy(pos).addScaledVector(dir, r.length + 0.012);
        probe.y = pos.y + dir.y * r.length + 0.018;
        r.loose = !this.core.ctx.physics.raycastInto(probe, DOWN, 0.053, CG.World, this.hit);
        r.lipChecked = true;
      }
      return this.draw(r, now, r.loose && pairs >= PAIRS + HANG);
    }
    if (now - r.end > 0.24) return -1;
    this.wake(r, r.length);
    hitPos.copy(pos).addScaledVector(dir, r.length);
    const size = Math.cbrt(r.mobile(r.length));
    if (this.cross(r, size)) return this.advance(r, now, pairs);
    if (r.carried) return -1;
    // Leave a little of the head behind the edge instead of centring
    // a spot on empty air.
    const d = Math.min(r.length, Math.max(0, r.front - size * 0.34));
    hitPos.copy(pos).addScaledVector(dir, d);
    const clearance = Math.min(r.half.x - Math.abs(r.origin.x + d * r.along.x),
      r.half.z - Math.abs(r.origin.z + d * r.along.z));
    if (clearance > 0.008) this.settle(now, hitPos, normal, Math.min(size, clearance * 3), r.seed);
    return -1;
  }

  private settle(now: number, p: Vector3, n: Vector3, size: number, seed: number): void {
    this.core.ctx.render.decals.bead?.(p, n, size, seed);
    if (n.y > 0.97) this.deposit(now, p, n, size);
    this.stats.settled++;
  }

  private draw(r: Flow, now: number, loose: boolean): number {
    const age = Math.max(0, Math.min(now, r.stop) - r.start);
    const d = Math.min(r.length, r.travel(age));
    const gather = loose ? smoothstep(r.stop, r.end, now) : 0;
    const size = Math.cbrt(r.mobile(d));
    const radius = r.radius(now, d);
    const a = r.origin, u = r.along;
    const first = -Math.min(r.back, radius);
    const last = Math.min(r.front, d + radius);
    const neck = Math.max(first, d - radius * 2);
    const tail = neck > first + 0.01 ? 6 : 0;
    // Spend half the pairs on the moving meniscus. Cross sections are
    // clipped to both side edges even when a drop skims a corner.
    for (let i = 0; i < PAIRS; ++i) {
      const s = i < tail ? first + (neck - first) * i / tail : neck + (last - neck) * (i - tail) / (PAIRS - 1 - tail);
      const wave = Math.sin(s * 65 + r.seed * 17) + 0.46 * Math.cos(s * 107 + r.seed * 31);
      const uHead = (s - d) / radius;
      const bulge = uHead < 0 ? Math.exp(-0.62 * uHead * uHead) : Math.sqrt(Math.max(0, 1 - uHead * uHead));
      const width = radius * (0.22 + wave * 0.061 + bulge * (0.78 + wave * 0.09));
      const drift = 0.15 * Math.sin(s * 44 + r.seed * 47) * Math.sin(s * 24) * (1 - bulge);
      const x = a.x + u.x * s, z = a.z + u.z * s;
      center.copy(pos).addScaledVector(dir, s).addScaledVector(normal, 0.003 + bulge * 0.002);
      left.copy(center).addScaledVector(side, -Math.min(width * (1 - wave * 0.08) - radius * drift, reach(x, z, -u.z, u.x, r.half)));
      right.copy(center).addScaledVector(side, Math.min(width * (1 + wave * 0.08) + radius * drift, reach(x, z, u.z, -u.x, r.half)));
      this.core.bloodHose.filmPair(left, right, side, !i, s * 16 + r.seed, -1, width,
        (s - first) / width, (last - s + gather * size * 0.135) / width);
    }
    if (!gather) return PAIRS;
    // Curl over a verified free edge and thin the neck behind the drop.
    // The centre of its last bulb is the next particle's exact origin.
    side.crossVectors(UP, dir).normalize();
    for (let i = 1; i <= HANG; ++i) {
      const t = i / HANG;
      const u = Math.min(1, t / 0.8);
      const width = size * (0.075 - 0.051 * gather * (1 - smoothstep(0.2, 0.75, t)));
      center.copy(pos).addScaledVector(dir, r.length + 0.012 * u * gather);
      center.y = pos.y + dir.y * r.length + 0.003 * (1 - u) - size * 0.135 * gather * u * u;
      if (i === HANG) center.y -= width;
      left.copy(center).addScaledVector(side, -width);
      right.copy(center).addScaledVector(side, width);
      this.core.bloodHose.filmPair(left, right, side, false, last * 16 + r.seed + t, -1, width, 1, HANG - i);
    }
    return PAIRS + HANG;
  }

  sync(now: number, pairs: number): void {
    const render = this.core.ctx.render;
    const enabled = Gore4.liquid && Gore5.liquid && DevFlags.liquidSheets && !this.core.stains.capturing &&
      render.qualityLevel !== 0 && !render.dynamicResolution?.starved;
    eye.setFromMatrixPosition(render.camera.matrixWorld);
    for (const r of this.slots) {
      if (!r.support.collider) continue;
      const used = enabled ? this.advance(r, now, pairs) : -1;
      if (used >= 0) pairs -= used;
      else {
        r.support.collider = null;
        this.stats.live--;
      }
    }
  }

  clear(): void {
    for (const r of this.slots) r.support.collider = null;
    const s = this.stats;
    s.live = s.started = s.merged = s.carried = s.crossed = s.drips = s.settled = 0;
  }
}
