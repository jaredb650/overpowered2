import * as THREE from 'three';
import { CG, type Ctx, type RayHit } from '../core/contracts';
import { BloodFlow, Gore14 } from '../core/gore14';
import { FallTip } from '../fx/layers/falls';
import { clamp, lerp, SeededRandom, smoothstep } from '../core/math';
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
  /** Streams out of a hole at least `streamsFrom` across half: one, and one more for each `streamsEach` over it, to `streamsMost`. */
  streamsFrom: 0.02, streamsEach: 0.02, streamsMost: 5,
  /** Half the width of the main one, against the hole's; how thick it is; the side ones against it. */
  sheet: 0.66, sheetThick: 0.012, side: 0.32,
  /** How fast it leaves over the lip. */
  streamPush: 0.5,
  /** Streams outlast the globs by this much. */
  streamLonger: 1.5,
  /** Laid on his back, a chest or belly fills and runs over his sides: how far out they are, for a hole `flank` across half and up. */
  flank: 0.055, flankOut: 0.17, flankWide: 1.5,
  /** Square metres of pool a second under a stream at full width, and how far across one gets. */
  poolGrow: 0.17, poolMost: 1.15,
  /** A hole that moves faster than this over the floor (m/s) leaves a trail of splats, not a pool. */
  poolStill: 1.1,
  /** Splashes round where the streams land: how many a hole lays, how long between two at first, how big. */
  marks: 11, markEvery: 0.16, markSize: 0.62,
};

/** One stream of a hole: where along its lip it runs over, how wide, and when it gives out. */
interface Stream { readonly tip: FallTip; along: number; width: number; thick: number; from: number; until: number; lying: boolean }

interface Spill {
  readonly streams: Stream[];
  count: number;
  pool: number;
  area: number;
  readonly poolAt: THREE.Vector3;
  poolNext: number;
  /** Splashes laid round the pool, and when the next is due. */
  marks: number;
  markNext: number;
  bone: THREE.Object3D | null;
  owner: THREE.Object3D | null;
  readonly at: THREE.Vector3;
  readonly out: THREE.Vector3;
  radius: number;
  strength: number;
  start: number;
  until: number;
  /** The globs give out before the streams do. */
  globsUntil: number;
  next: number;
  seen: boolean;
  sloshed: number;
  readonly last: THREE.Vector3;
  readonly speed: THREE.Vector3;
}

const p = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3(), lip = new THREE.Vector3(), dir = new THREE.Vector3(), carry = new THREE.Vector3();
const flank = new THREE.Vector3(), spine = new THREE.Vector3(), across = new THREE.Vector3(), fallV = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), DOWN = new THREE.Vector3(0, -1, 0);
const q = new THREE.Quaternion(), s = new THREE.Vector3(), eye = new THREE.Vector3();

/**
 * Holes that keep spilling: each sits in a bone, so it goes where the body goes, and its blood leaves over whichever part of
 * its edge is lowest just then. Cosmetic, off its own dice.
 */
export class Spills {
  private readonly spills: Spill[] = Array.from({ length: SpillTuning.max }, () => ({
    streams: Array.from({ length: SpillTuning.streamsMost }, () => ({ tip: new FallTip(), along: 0, width: 0, thick: 0, from: 0, until: 0, lying: false })),
    count: 0, pool: -1, area: 0, poolAt: new THREE.Vector3(), poolNext: 0, marks: 0, markNext: 0,
    bone: null, owner: null, at: new THREE.Vector3(), out: new THREE.Vector3(), radius: 0, strength: 0, start: 0, until: 0, globsUntil: 0, next: 0,
    seen: false, sloshed: 0, last: new THREE.Vector3(), speed: new THREE.Vector3(),
  }));
  private readonly random = new SeededRandom();
  private readonly hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  /** Pieces of stream let go since the last `clear`. For checks. */
  poured = 0;
  live = 0;
  /** Gouts let go since the last `clear`. For checks. */
  thrown = 0;

  /** `wet`: told of a pool that can be stepped and lain in. */
  constructor(private readonly ctx: Ctx, private readonly wet?: (at: THREE.Vector3, r: number) => void) {}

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
    x.globsUntil = now + seconds;
    x.next = now + 0.03;
    x.seen = false;
    x.sloshed = now + 0.25;
    x.speed.set(0, 0, 0);
    this.openStreams(x, now, seconds);
    x.until = now + seconds * (x.count ? SpillTuning.streamLonger : 1);
  }

  private openStreams(x: Spill, now: number, seconds: number): void {
    const t = SpillTuning, rnd = this.random.next;
    for (const f of x.streams) f.tip.born = -1;
    x.pool = -1;
    x.area = x.marks = x.markNext = 0;
    x.count = !Gore14.streams || !this.ctx.fx.bloodFall || x.radius < t.streamsFrom ? 0
      : Math.min(t.streamsMost, 1 + Math.floor((x.radius - t.streamsFrom) / t.streamsEach));
    for (let i = 0; i < x.count; i++) {
      const f = x.streams[i]!;
      f.tip.seed = rnd();
      f.tip.splashAt = 0;
      f.from = now + (i ? 0.05 + 0.3 * rnd() : 0.02);
      if (!i) {
        // The one that carries it: a sheet over the middle of the lip.
        f.along = (rnd() - 0.5) * 0.25;
        f.width = x.radius * t.sheet * lerp(0.85, 1.1, rnd());
        f.thick = Math.min(t.sheetThick, x.radius * 0.24);
        f.until = now + seconds * t.streamLonger;
      } else {
        // Beside it, on either side in turn, ropes and rivulets.
        f.along = (i % 2 ? 1 : -1) * lerp(0.5, 0.95, rnd()) * (i > 2 ? 0.7 : 1);
        f.width = x.radius * t.sheet * t.side * lerp(0.35, 1, rnd());
        f.thick = Math.max(0.0035, f.width * lerp(0.6, 0.95, rnd()));
        f.until = now + seconds * t.streamLonger * lerp(0.45, 0.95, rnd());
      }
    }
  }

  /** Stops what leaves by `bone`s of this body, or all of it. */
  close(owner: THREE.Object3D): void {
    for (const x of this.spills) if (x.bone && x.owner === owner) this.drop(x);
  }

  clear(): void {
    for (const x of this.spills) if (x.bone) this.drop(x);
    this.random.seed(0x59177);
    this.thrown = this.poured = 0;
  }

  private drop(x: Spill): void {
    // What has left goes on falling by itself.
    for (const f of x.streams) f.tip.born = -1;
    x.count = 0;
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
      const age = clamp((now - x.start) / (x.globsUntil - x.start)), left = (1 - age) ** 1.3 * x.strength;
      // The lowest part of its edge.
      lip.set(0, -1, 0).addScaledVector(n, n.y);
      if (lip.lengthSq() > 1e-5) lip.normalize();
      if (x.count) this.pour(x, now, dt);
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
      if (now < x.next || now >= x.globsUntil) continue;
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

  /** One frame of a hole's streams. `p`, `n` and `lip` are where it is, how it faces and its lowest edge. */
  private pour(x: Spill, now: number, dt: number): void {
    const t = SpillTuning, { fx } = this.ctx, k = BloodFlow.streams;
    // Turned up there is no edge to fall over. A small hole only wells (surfaceBlood.ts); a trunk's fills and runs over his flanks.
    const up = smoothstep(0.55, 0.8, n.y), over = x.radius >= t.flank ? Math.abs(up * 2 - 1) : 1 - up, lying = up > 0.5 && x.radius >= t.flank;
    if (lying) {
      flank.set(1, 0, 0).applyQuaternion(q);
      flank.y = 0;
      if (flank.lengthSq() < 0.05) flank.set(1, 0, 0);
      flank.normalize();
      spine.set(-flank.z, 0, flank.x);
    }
    across.crossVectors(n, lip);
    if (across.lengthSq() < 1e-4) across.set(1, 0, 0);
    across.normalize();
    const flat = Math.hypot(x.speed.x, x.speed.z);
    let fed = 0;
    for (let i = 0; i < x.count; i++) {
      const f = x.streams[i]!;
      const age = clamp((now - f.from) / (f.until - f.from));
      let wide = 0;
      if (k > 0 && now >= f.from && age < 1 && over > 0.02) {
        // Comes on in a tenth of a second, beats with the heart, thins, and at the end comes and goes.
        const beat = 0.84 + 0.16 * Math.sin((now - x.start) * 8.4 + 1.2 + i), left = (1 - age) ** 0.75;
        const gasp = age < 0.6 ? 1 : smoothstep(-0.5, 0.3, Math.sin(now * (2.6 + i) + f.tip.seed * 9) + 1.4 * (1 - age));
        wide = Math.min(1, (now - f.from) / 0.1) * beat * left * gasp * over * Math.sqrt(k) * Math.sqrt(x.strength);
      }
      if (wide <= 0.03 && f.tip.width <= 0) { f.tip.born = -1; continue; }
      if (wide <= 0.03) wide = 0;
      if (f.lying !== lying) { f.lying = lying; f.tip.born = -1; }
      // Side to side along the lip, which curves up at its ends.
      s.copy(p).addScaledVector(lip, x.radius * 0.86 * Math.sqrt(1 - 0.7 * f.along * f.along)).addScaledVector(across, f.along * x.radius).addScaledVector(n, 0.006);
      fallV.copy(n).multiplyScalar(t.streamPush * lerp(0.55, 1, wide));
      fallV.y = Math.max(fallV.y, -0.4) - 0.12;
      let broad = f.width * wide;
      if (lying) {
        // By turns down one side of him and the other, spread along his ribs.
        const side = i % 2 ? -1 : 1, size = x.radius / 0.09;
        s.copy(p).addScaledVector(flank, side * t.flankOut * size).addScaledVector(spine, (f.along * 1.1 + (i > 1 ? 0.35 * side : 0)) * x.radius);
        s.y -= 0.055 * size;
        across.copy(spine);
        fallV.copy(flank).multiplyScalar(side * 0.34);
        broad *= t.flankWide * (i ? 1.6 : 1);
      }
      fallV.addScaledVector(x.speed, 0.7);
      fx.bloodFall!(f.tip, s, fallV, across, broad, f.thick * Math.sqrt(wide), i ? 0.3 : 0.2);
      this.poured++;
      if (!wide || !f.tip.lands || now - f.from < f.tip.time) continue;
      fed += wide * f.width / (x.radius * t.sheet);
      // On the move it leaves a trail where it goes.
      if (flat > t.poolStill && now >= x.poolNext) {
        x.poolNext = now + 0.05;
        this.ctx.render.decals.splat(f.tip.land, UP, 0.16 + f.width * 3.5, fallV.setY(-3), 'drop', undefined, this.random.next);
      }
    }
    if (fed && flat <= t.poolStill) this.feed(x, now, dt * fed * Math.min(1.4, x.radius / 0.09));
  }

  /** The pool under a hole's main stream spreads by what falls into it. A new one starts when the stream has moved off it. */
  private feed(x: Spill, now: number, much: number): void {
    const { decals } = this.ctx.render, t = SpillTuning, { land } = x.streams[0]!.tip;
    if (x.marks < t.marks && now >= x.markNext) {
      // It does not lie down quietly: it bursts where it hits and throws a ragged edge round the pool.
      const rnd = this.random.next, f = x.streams[x.marks % x.count]!, a = rnd() * Math.PI * 2, off = 0.02 * x.marks * rnd();
      const share = Math.min(1.25, Math.sqrt(x.radius / 0.09) * Math.sqrt(BloodFlow.streams));
      x.markNext = now + t.markEvery * (1 + 0.45 * x.marks++);
      if (f.tip.lands && f.tip.width > 0) {
        s.set(f.tip.land.x + Math.cos(a) * off, f.tip.land.y, f.tip.land.z + Math.sin(a) * off);
        decals.splat(s, UP, t.markSize * share * lerp(0.6, 1.15, rnd()) * (x.marks < 3 ? 0.7 : 1), fallV.set(Math.cos(a) * 0.5, -4.6, Math.sin(a) * 0.5), 'drop', undefined, rnd);
      }
    }
    if (!decals.placePool || !decals.updatePool) return;
    const across = Math.sqrt(x.area * 4 / Math.PI);
    if (x.pool >= 0 && (Math.hypot(land.x - x.poolAt.x, land.z - x.poolAt.z) > across * 0.42 + 0.08 || Math.abs(land.y - x.poolAt.y) > 0.1)) x.pool = -1;
    if (x.pool < 0) {
      s.copy(land).addScaledVector(UP, 0.2);
      if (!this.ctx.physics.raycastInto(s, DOWN, 0.5, CG.World, this.hit)) return;
      x.poolAt.copy(land);
      x.area = 0.004;
      x.pool = decals.placePool(this.hit.point, this.hit.normal, 0.07, this.random.next() * Math.PI * 2, lerp(1.05, 1.3, this.random.next()), 'death', undefined, this.random.next);
    }
    x.area += much * t.poolGrow;
    // Ten times a second is as often as anyone can see it spread.
    if (now < x.poolNext) return;
    x.poolNext = now + 0.1;
    const wide = Math.min(t.poolMost, Math.sqrt(x.area * 4 / Math.PI));
    if (!decals.updatePool(x.pool, wide, now)) x.pool = -1;
    this.wet?.(x.poolAt, wide * 0.4);
  }

  /** The gore setting's share of `count`. */
  static amount(count: number): number {
    return Math.max(1, Math.round(count * BloodTuning.amount));
  }
}
