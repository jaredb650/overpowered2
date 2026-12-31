import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { Gore14 } from '../core/gore14';
import { clamp, lerp, SeededRandom } from '../core/math';
import { BloodTuning } from './blood';

/** What an opened body slops out (gore 14): numbers for `Spills`. Metres and seconds. */
export const SpillTuning = {
  max: 24,
  /** Seconds between two gouts out of one hole at its strongest, and by the end. */
  every: 0.034, everyLast: 0.3,
  /** Speed out of the hole at full pressure, over what gravity does. */
  push: 1.15,
  /** A usual glob of it. */
  size: 0.027,
  /** The hole's own fall stopping short by this much (m/s) throws what is in it back out, once in `sloshRest` s. */
  slosh: 2.4, sloshRest: 0.5,
  /** Lower than this over the floor, facing it, a hole only feeds the pool. */
  low: 0.1,
  far: 40,
};

interface Spill {
  bone: THREE.Object3D | null;
  owner: THREE.Object3D | null;
  readonly at: THREE.Vector3;
  readonly out: THREE.Vector3;
  radius: number;
  strength: number;
  start: number;
  until: number;
  next: number;
  seen: boolean;
  sloshed: number;
  readonly last: THREE.Vector3;
  readonly speed: THREE.Vector3;
}

const p = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3(), lip = new THREE.Vector3(), dir = new THREE.Vector3(), carry = new THREE.Vector3();
const q = new THREE.Quaternion(), s = new THREE.Vector3(), eye = new THREE.Vector3();

/**
 * Holes that keep spilling: each sits in a bone, so it goes where the body goes, and its blood leaves over whichever part of
 * its edge is lowest just then. Cosmetic, off its own dice.
 */
export class Spills {
  private readonly spills: Spill[] = Array.from({ length: SpillTuning.max }, () => ({
    bone: null, owner: null, at: new THREE.Vector3(), out: new THREE.Vector3(), radius: 0, strength: 0, start: 0, until: 0, next: 0,
    seen: false, sloshed: 0, last: new THREE.Vector3(), speed: new THREE.Vector3(),
  }));
  private readonly random = new SeededRandom();
  live = 0;
  /** Gouts let go since the last `clear`. For checks. */
  thrown = 0;

  constructor(private readonly ctx: Ctx) {}

  /**
   * Opens a hole in `bone` at the world point `at`, facing `out`, `radius` across half, that spills for `seconds`. One at the
   * same place (a second shot into it) is opened further instead.
   */
  open(bone: THREE.Object3D | undefined, owner: THREE.Object3D, at: THREE.Vector3, out: THREE.Vector3, radius: number, strength: number, seconds: number): void {
    if (!Gore14.spill || !bone || !this.ctx.fx.globBurst) return;
    const now = this.ctx.time.elapsed;
    bone.updateWorldMatrix(true, false);
    p.copy(at);
    bone.worldToLocal(p);
    let into: Spill | undefined;
    for (const x of this.spills) if (x.bone === bone && x.at.distanceToSquared(p) < 0.0144) into = x;
    into ??= this.spills.find(x => !x.bone);
    if (!into) for (const x of this.spills) if (!into || x.until < into.until) into = x;
    const x = into!;
    if (!x.bone) this.live++;
    x.bone = bone;
    x.owner = owner;
    x.at.copy(p);
    bone.getWorldQuaternion(q);
    x.out.copy(out).normalize().applyQuaternion(q.invert());
    x.radius = radius;
    x.strength = strength;
    x.start = now;
    x.until = now + seconds;
    x.next = now + 0.03;
    x.seen = false;
    x.sloshed = now + 0.25;
    x.speed.set(0, 0, 0);
  }

  /** Stops what leaves by `bone`s of this body, or all of it. */
  close(owner: THREE.Object3D): void {
    for (const x of this.spills) if (x.bone && x.owner === owner) this.drop(x);
  }

  clear(): void {
    for (const x of this.spills) if (x.bone) this.drop(x);
    this.random.seed(0x59177);
    this.thrown = 0;
  }

  private drop(x: Spill): void {
    x.bone = x.owner = null;
    this.live--;
  }

  update(dt: number): void {
    if (!this.live || dt <= 0) return;
    const t = SpillTuning, now = this.ctx.time.elapsed, rnd = this.random.next, { fx } = this.ctx;
    const camera = this.ctx.render?.camera;
    if (camera) eye.copy(camera.position);
    for (const x of this.spills) {
      const { bone, owner } = x;
      if (!bone) continue;
      if (now >= x.until || !owner?.parent || !owner.visible) { this.drop(x); continue; }
      bone.updateWorldMatrix(true, false);
      p.copy(x.at).applyMatrix4(bone.matrixWorld);
      bone.matrixWorld.decompose(s, q, v);
      // A folded-away limb is a point: nothing comes out of it.
      if (Math.abs(v.x) < 0.05) { this.drop(x); continue; }
      n.copy(x.out).applyQuaternion(q);
      const before = x.speed.length();
      if (x.seen) {
        v.subVectors(p, x.last).divideScalar(dt);
        // Teleports are not speed.
        if (v.lengthSq() > 400) v.set(0, 0, 0);
        x.speed.lerp(v, 1 - Math.exp(-dt * 26));
      }
      x.last.copy(p);
      x.seen = true;
      if (camera && eye.distanceToSquared(p) > t.far * t.far) continue;
      const age = clamp((now - x.start) / (x.until - x.start)), left = (1 - age) ** 1.3 * x.strength;
      // The lowest part of its edge.
      lip.set(0, -1, 0).addScaledVector(n, n.y);
      if (lip.lengthSq() > 1e-5) lip.normalize();
      const lost = before - x.speed.length();
      if (lost > t.slosh * Math.min(1, dt * 14) && before > t.slosh && now > x.sloshed && left > 0.15) {
        // He hit something: what was in him keeps going, and comes out.
        x.sloshed = now + t.sloshRest;
        dir.copy(n).multiplyScalar(0.8).addScaledVector(x.speed, 0.12);
        dir.y += 0.35;
        fx.globBurst!(p, dir.normalize(), {
          count: Math.round(lerp(3, 8, left)), speed: 2.6, size: t.size * 1.05, spread: 0.75, up: 0.7, width: x.radius * 0.5, seconds: 0.06, tone: 0.35,
        });
        this.thrown++;
      }
      if (now < x.next) continue;
      // The heart, or what is left of it: it comes in heaves.
      const heave = 0.45 + 0.55 * Math.max(0, Math.sin((now - x.start) * 8.4 + 1.2)) ** 1.5;
      x.next = now + lerp(t.everyLast, t.every, left) * lerp(0.75, 1.3, rnd());
      if (n.y < -0.5 && this.ctx.world?.nav?.groundHeight) {
        const floor = this.ctx.world.nav.groundHeight(p.x, p.y, p.z);
        if (Number.isFinite(floor) && p.y - floor < t.low) continue;
      }
      // Facing up it wells over an edge, now here and now there; upright it falls over its lip.
      const up = Math.max(0, n.y);
      if (up > 0.75) {
        const a = rnd() * Math.PI * 2;
        lip.set(Math.cos(a), 0, Math.sin(a)).addScaledVector(n, -(Math.cos(a) * n.x + Math.sin(a) * n.z)).normalize();
      }
      const along = (rnd() - 0.5) * 1.2;
      dir.crossVectors(n, lip).multiplyScalar(along * x.radius);
      s.copy(p).addScaledVector(lip, x.radius * lerp(0.35, 0.85, rnd())).add(dir).addScaledVector(n, 0.012);
      dir.copy(n).multiplyScalar(lerp(1, 0.35, up)).addScaledVector(lip, up > 0.75 ? 0.9 : 0.25).normalize();
      // It lags behind a body that is thrown, so it strings out along the way he went.
      carry.copy(x.speed).multiplyScalar(lerp(0.35, 0.8, rnd()));
      fx.globBurst!(s, dir, {
        count: left > 0.72 ? 2 : 1, speed: t.push * lerp(0.35, 1, left) * (0.4 + heave) / 0.75, size: t.size * lerp(0.5, 1.05, left) * lerp(0.75, 1.25, heave),
        spread: 0.28, up: up > 0.75 ? 0.35 : 0.05, width: 0.008, seconds: 0, leave: lerp(0.09, 0.17, rnd()), lobes: 5, stretch: 0.2,
        tone: 0.32, torn: 0.55, stain: 0.85, carry,
      });
      this.thrown++;
    }
  }

  /** The gore setting's share of `count`. */
  static amount(count: number): number {
    return Math.max(1, Math.round(count * BloodTuning.amount));
  }
}
