/**
 * Fire as gameplay. Two kinds ride through here.
 *
 * The Burner's fire: invisible bodies in the stream fx.flame draws, each swelling as it travels, so his is a cone.
 *
 * The Kiln's napalm: globs of burning liquid on a ring, oldest out. Each falls under gravity, so the stream is an arc, and
 * the chain of globs in firing order is the hose fx.hose draws, bending as the aim swings. A glob that reaches the world
 * splashes and feeds a burning patch there, on floors and walls alike. Patches are pooled and burn on for seconds,
 * setting alight anyone who stands in them. They never look for the player: his own napalm does not hurt him, as his
 * flames never did.
 */
import * as THREE from 'three';
import { CG, type Ctx, type PlayerSystem, type RayHit } from '../core/contracts';
import { toldKill, type EnemyInstance, type ExplosionSpec, type ProjectileSpec, type Team } from '../core/gameplay';
import { clamp, lerp, rand } from '../core/math';
import type { Combat } from './Combat';
import { TUNING } from './data';
import { closestOnSegment, closestSegmentPoints } from './geometry';
import { FUEL, KILN_MODS, LOOK_STEP, PLAIN_STREAM, STREAMS, brand, refuel, sizzle, streamAt, type Stream } from './kilnMods';

const MAX_FLAMES = 160;
/**
 * 30 globs a second for `napalm.life` seconds is 66, a lob that long, and 84 for the 2.8 s of one through the high-pressure
 * nozzle (kilnMods.ts). A flat shot lands in 0.6 s, 18 globs.
 */
const MAX_GLOBS = 96;
/** Co-op: the friends' streams drawn here share one ring this long, a glob every `FRIEND_EVERY` s each. */
const MAX_FRIEND_GLOBS = 72;
export const FRIEND_EVERY = 1 / 15;
/** Players whose streams can be on one screen: this one's and three friends'. */
const HOSES = 4;
const MAX_HITS = 3;
/** A flame loses this much of its bite each time it licks something. */
const BITE_DECAY = 0.7;
const BODY_RADIUS = 0.35;
const PLAYER_RADIUS = 0.45;
const SCORCH_GAP = 0.12;
const MARKER_GAP = 0.14;
const SPLASH_SOUND_GAP = 0.13;
/** Seconds between 3D sizzle pops from burning thermite pools. */
const SIZZLE_SOUND_GAP = 0.42;
/** Globs fired further apart than this are two strands, not one hose. */
const STRAND_GAP = 0.09;
/** The hose leaves the nozzle and slides onto the true path, from the eye, over this long. */
const SLIDE = 0.16;
/** Floats a chain point: x y z, age, the glob's serial (the texture rides on it), and 1 where a strand starts. */
export const HOSE_STRIDE = 6;
/** Past this many burning patches each one burns thinner on screen, so a floor of them costs what twelve do. */
const PATCH_BUDGET = 12;

interface Flame {
  live: boolean;
  serial: number;
  team: Team;
  napalm: boolean;
  damage: number;
  source: string;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  /** Napalm only: from the true path to the nozzle at birth, slid away over SLIDE. */
  offset: THREE.Vector3;
  born: number;
  rise: number;
  age: number;
  life: number;
  hits: number[];
  hitCount: number;
  /** Co-op: whose stream it is, 0 the player's own, 1 to 3 a friend's drawn here (which burns nobody). */
  owner: number;
  /** Napalm only: the stream it is of, fuel and nozzle (kilnMods.ts). The plain one unless a mod is fitted. */
  mix: Stream;
}

export interface Patch {
  live: boolean;
  /** Co-op: laid by a friend's stream drawn here. It burns to be seen, and sets nobody alight: the host says who burns. */
  cosmetic: boolean;
  serial: number;
  position: THREE.Vector3;
  normal: THREE.Vector3;
  radius: number;
  /** Seconds since the last glob fed it. */
  age: number;
  source: string;
  /** The stream that last fed it (kilnMods.ts): a gel pool is wider and burns longer, a thermite pool spits and sears. */
  mix: Stream;
  /** Seconds it has burnt since it was lit, whoever feeds it. */
  burnt: number;
}

function makeFlame(): Flame {
  return {
    live: false, serial: 0, team: 'player', napalm: false, damage: 0, source: '', position: new THREE.Vector3(),
    velocity: new THREE.Vector3(), offset: new THREE.Vector3(), born: 0, rise: 0, age: 0, life: 0,
    hits: new Array<number>(MAX_HITS).fill(-1), hitCount: 0, owner: 0, mix: PLAIN_STREAM,
  };
}

export class Flames {
  private readonly pool: Flame[] = [];
  private readonly globs: Flame[] = [];
  /** Co-op: the friends' globs, one ring for all of them. */
  private readonly friends: Flame[] = [];
  private friendHead = 0;
  private friendCount = 0;
  /** Each stream's nozzle, by owner: where its hose is drawn from while it pours. */
  private readonly nozzles: (THREE.Vector3 | null)[] = new Array<THREE.Vector3 | null>(HOSES).fill(null);
  private readonly spec: ProjectileSpec = { origin: new THREE.Vector3(), velocity: new THREE.Vector3(), kind: 'flame', team: 'player', damage: 0, source: 'kiln' };
  readonly patches: Patch[] = [];
  private serial = 0;
  private count = 0;
  private globHead = 0;
  private globCount = 0;
  private patchCount = 0;
  private patchSerial = 0;
  private clock = 0;
  private hoseDrawn = false;
  /** The live muzzle the weapon passes as `visualFrom`. Read every frame, so the hose stays on the nozzle. */
  private readonly chain = new Float32Array((MAX_GLOBS + MAX_FRIEND_GLOBS + HOSES) * HOSE_STRIDE);
  private readonly nearby: EnemyInstance[] = [];
  private readonly dir = new THREE.Vector3();
  private readonly near = new THREE.Vector3();
  private readonly head = new THREE.Vector3();
  private readonly end = new THREE.Vector3();
  private readonly drawn = new THREE.Vector3();
  private readonly wallHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private scorchClock = 0;
  private markerClock = 0;
  private vehicleMarkerClock = 0;
  private splashClock = 0;
  private readonly thermitePoolSpec: ExplosionSpec = { radius: 0, damage: 0, kind: 'barrel', source: 'kiln_thermite', team: 'player' };
  /** This frame's share of speed each stream keeps, by `Stream.look`. */
  private readonly drags = new Float32Array(STREAMS.length);
  private sizzleClock = 0;

  constructor(private readonly ctx: Ctx, private readonly combat: Combat) {
    for (let i = 0; i < MAX_FLAMES; i++) this.pool.push(makeFlame());
    for (let i = 0; i < MAX_GLOBS; i++) this.globs.push(makeFlame());
    for (let i = 0; i < MAX_FRIEND_GLOBS; i++) this.friends.push(makeFlame());
    for (let i = 0; i < TUNING.napalm.patch.max; i++) {
      this.patches.push({
        live: false, cosmetic: false, serial: 0, position: new THREE.Vector3(), normal: new THREE.Vector3(), radius: 0, age: 0, source: '',
        mix: PLAIN_STREAM, burnt: 0,
      });
    }
  }

  init(): void {}

  clear(): void {
    for (const f of this.pool) f.live = false;
    for (const g of this.globs) g.live = false;
    for (const g of this.friends) g.live = false;
    for (const p of this.patches) p.live = false;
    this.count = this.globCount = this.friendCount = this.patchCount = 0;
    if (this.hoseDrawn) this.ctx.fx.hose?.(this.chain, 0);
    this.hoseDrawn = false;
  }

  get alive(): number {
    return this.count + this.globCount;
  }

  /** Co-op: globs of friends' streams in the air here. */
  get watched(): number {
    return this.friendCount;
  }

  /**
   * Co-op: one glob of a friend's Kiln, drawn on this screen (weapons/watch.ts). It flies, joins that friend's own strand of
   * the hose from `nozzle`, splashes and feeds a burning patch as the shooter's does, and bites and burns nobody.
   * `owner` is 1 to 3, one a friend.
   */
  friendGlob(owner: number, origin: THREE.Vector3, velocity: THREE.Vector3, nozzle: THREE.Vector3, look = 0): void {
    if (owner < 1 || owner >= HOSES) return;
    const spec = this.spec;
    spec.origin.copy(origin);
    spec.velocity.copy(velocity);
    spec.visualFrom = nozzle;
    spec.kiln = look;
    const g = this.friends[this.friendHead]!;
    this.friendHead = (this.friendHead + 1) % MAX_FRIEND_GLOBS;
    if (!g.live) this.friendCount++;
    this.fillGlob(g, spec, owner);
  }

  /** Patches burning now. */
  get burning(): number {
    return this.patchCount;
  }

  spawn(spec: ProjectileSpec): void {
    // Only the Kiln fires player flames, and the Kiln fires napalm.
    if (spec.team === 'player') {
      this.spawnGlob(spec);
      return;
    }
    let f: Flame | undefined;
    let oldest = this.pool[0]!;
    for (let i = 0; i < MAX_FLAMES; i++) {
      const candidate = this.pool[i]!;
      if (!candidate.live) {
        f = candidate;
        break;
      }
      if (candidate.serial < oldest.serial) oldest = candidate;
    }
    if (!f) {
      f = oldest;
      this.count--;
    }
    this.fill(f, spec);
    f.life = spec.lifetime ?? TUNING.kiln.life;
    this.count++;
    if (!spec.silent) {
      // Enemy burners spawn flames on a tick rather than every frame, so each one carries a tick's worth of fire.
      const speed = spec.velocity.length();
      if (speed > 1e-3) this.ctx.fx.flame(spec.origin, this.dir.copy(spec.velocity).divideScalar(speed), 3);
    }
  }

  private fill(f: Flame, spec: ProjectileSpec): void {
    f.live = true;
    f.serial = ++this.serial;
    f.team = spec.team;
    f.napalm = false;
    f.damage = spec.damage;
    f.source = spec.source;
    f.position.copy(spec.origin);
    f.velocity.copy(spec.velocity);
    f.offset.set(0, 0, 0);
    f.born = this.clock;
    f.rise = spec.gravity ?? 0;
    f.age = 0;
    f.hitCount = 0;
    f.owner = 0;
  }

  private spawnGlob(spec: ProjectileSpec): void {
    const g = this.globs[this.globHead]!;
    this.globHead = (this.globHead + 1) % MAX_GLOBS;
    if (!g.live) this.globCount++;
    this.fillGlob(g, spec, 0);
  }

  private fillGlob(g: Flame, spec: ProjectileSpec, owner: number): void {
    // The plain stream, or the one the gun's mods make of it.
    const n = (g.mix = streamAt(spec.kiln));
    this.fill(g, spec);
    g.owner = owner;
    g.napalm = true;
    g.rise = spec.gravity ?? n.gravity;
    g.life = spec.lifetime ?? n.life;
    // Two slow beats out of step, so the hose sways and never repeats a shape.
    const t = this.clock;
    g.velocity.x += Math.sin(t * 7.3) * n.wobble + rand(-0.12, 0.12);
    g.velocity.y += Math.sin(t * 5.1 + 1.7) * n.wobble * 0.7;
    g.velocity.z += Math.cos(t * 6.1) * n.wobble + rand(-0.12, 0.12);
    this.nozzles[owner] = spec.visualFrom ?? null;
    if (spec.visualFrom) g.offset.subVectors(spec.visualFrom, spec.origin);
  }

  update(dt: number): void {
    if (dt <= 0) return;
    this.clock += dt;
    this.scorchClock -= dt;
    this.markerClock -= dt;
    this.vehicleMarkerClock -= dt;
    this.splashClock -= dt;
    this.sizzleClock -= dt;
    if (this.count > 0) this.updateFlames(dt);
    if (this.globCount > 0 || this.friendCount > 0 || this.hoseDrawn) this.updateGlobs(dt);
    if (this.patchCount > 0) this.updatePatches(dt);
  }

  private updateFlames(dt: number): void {
    const drag = Math.exp(-TUNING.kiln.drag * dt);
    for (let i = 0; i < MAX_FLAMES; i++) {
      const f = this.pool[i]!;
      if (!f.live) continue;
      f.age += dt;
      if (f.age >= f.life) {
        this.kill(f);
        continue;
      }
      f.velocity.multiplyScalar(drag);
      f.velocity.y += f.rise * dt;
      this.move(f, dt);
      if (!f.live) continue;
      if (f.team === 'player') this.lickEnemies(f);
      else this.lickPlayer(f);
    }
  }

  private updateGlobs(dt: number): void {
    const drags = this.drags;
    for (let i = 0; i < STREAMS.length; i++) drags[i] = Math.exp(-STREAMS[i]!.drag * dt);
    for (let i = 0; i < MAX_GLOBS; i++) {
      const g = this.globs[i]!;
      if (!g.live) continue;
      g.age += dt;
      if (g.age >= g.life) {
        this.kill(g);
        continue;
      }
      g.velocity.multiplyScalar(drags[g.mix.look]!);
      g.velocity.y += g.rise * dt;
      this.move(g, dt);
      if (g.live) this.lickEnemies(g);
    }
    if (this.friendCount > 0) {
      for (let i = 0; i < MAX_FRIEND_GLOBS; i++) {
        const g = this.friends[i]!;
        if (!g.live) continue;
        g.age += dt;
        if (g.age >= g.life) {
          this.kill(g);
          continue;
        }
        g.velocity.multiplyScalar(drags[g.mix.look]!);
        g.velocity.y += g.rise * dt;
        this.move(g, dt);
        // A friend's thermite hurries the fire on whoever it touches, as their own game's does: on the host, where they burn.
        if (g.live && g.mix.burnRate > 1) this.brandNear(g.position, this.radius(g), g.mix.burnRate);
      }
    }
    this.drawHose();
  }

  /** Newest first, from the nozzle out. A dead glob or a pause in firing starts a new strand. */
  private drawHose(): void {
    let n = this.strand(this.globs, this.globHead, MAX_GLOBS, 0, 0);
    // Co-op: each friend's stream is its own strand, from their own nozzle.
    if (this.friendCount > 0) for (let owner = 1; owner < HOSES; owner++) n = this.strand(this.friends, this.friendHead, MAX_FRIEND_GLOBS, owner, n);
    if (n === 0 && !this.hoseDrawn) return;
    this.ctx.fx.hose?.(this.chain, n);
    this.hoseDrawn = n > 0;
  }

  /**
   * One player's globs out of `ring`, newest first, written into the chain from point `n` on: a strand from their nozzle,
   * broken where the trigger was let go. Returns the next free point.
   */
  private strand(ring: Flame[], head: number, size: number, owner: number, n: number): number {
    let newer: Flame | null = null;
    const nozzle = this.nozzles[owner];
    let first = true;
    for (let k = 1; k <= size; k++) {
      const g = ring[(head - k + size) % size]!;
      if (g.owner !== owner && g.live) continue;
      if (!g.live) {
        // Another friend's dead glob in the shared ring says nothing about this strand.
        if (g.owner === owner) {
          newer = null;
          first = false;
        }
        continue;
      }
      // A friend's globs come half as often, and a hitch in their word must not cut the hose in two.
      const start = !newer || newer.born - g.born > (owner === 0 ? STRAND_GAP : STRAND_GAP * 2.5);
      if (first && nozzle && this.clock - g.born < (owner === 0 ? STRAND_GAP : STRAND_GAP * 2.5)) {
        this.write(n++, nozzle, 0, g.serial + 1, 1, g.mix.look);
        this.write(n++, this.place(g), g.age, g.serial, 0, g.mix.look);
      } else {
        this.write(n++, this.place(g), g.age, g.serial, start ? 1 : 0, g.mix.look);
      }
      first = false;
      newer = g;
    }
    return n;
  }

  private place(g: Flame): THREE.Vector3 {
    const slide = Math.max(0, 1 - g.age / SLIDE);
    return this.drawn.copy(g.position).addScaledVector(g.offset, slide * slide);
  }

  private write(i: number, p: THREE.Vector3, age: number, serial: number, start: number, look = 0): void {
    const c = this.chain;
    const o = i * HOSE_STRIDE;
    if (o + HOSE_STRIDE > c.length) return;
    c[o] = p.x;
    c[o + 1] = p.y;
    c[o + 2] = p.z;
    c[o + 3] = age;
    c[o + 4] = serial % LOOK_STEP + look * LOOK_STEP;
    c[o + 5] = start;
  }

  private kill(f: Flame): void {
    f.live = false;
    if (f.owner > 0) this.friendCount--;
    else if (f.napalm) this.globCount--;
    else this.count--;
  }

  private radius(f: Flame): number {
    if (f.napalm) {
      const r = f.mix.radius;
      return lerp(r[0], r[1], f.age / f.life);
    }
    const k = TUNING.kiln;
    return lerp(k.startRadius, k.endRadius, f.age / f.life);
  }

  private move(f: Flame, dt: number): void {
    const c = this.ctx;
    const speed = f.velocity.length();
    if (speed < 1e-3) return;
    const dir = this.dir.copy(f.velocity).divideScalar(speed);
    const len = speed * dt;
    const hasInto = typeof c.physics.raycastInto === 'function';
    const wall = hasInto
      ? (c.physics.raycastInto(f.position, dir, len, CG.World, this.wallHit) ? this.wallHit : null)
      : c.physics.raycast(f.position, dir, len, CG.World);
    if (!wall) {
      f.position.addScaledVector(dir, len);
      return;
    }
    if (f.team === 'player' && f.damage > 0) c.world.objects?.damageExplosive(wall.collider, f.damage, f.source, wall.point);
    if (f.team === 'player' && f.napalm && f.owner === 0 && f.mix.fuel === FUEL.thermite && f.damage > 0) {
      const quiet = this.vehicleMarkerClock > 0;
      const hit = c.enemies.vehicles?.shot(wall.collider, wall.point, f.damage * KILN_MODS.thermite.vehicleGlob, 'kiln_thermite', quiet) === true;
      if (hit) {
        if (!quiet) this.vehicleMarkerClock = MARKER_GAP;
        c.fx.sparks(wall.point, wall.normal, 6, 0xffd27a);
      }
    }
    if (f.napalm) {
      // Liquid does not slide off: it splashes and stays, burning.
      this.feed(wall.point, wall.normal, f.source, f.owner > 0, f.mix);
      c.fx.napalmSplash?.(wall.point, wall.normal);
      if (f.mix.fuel) c.fx.kilnSplash?.(wall.point, wall.normal, f.mix.fuel);
      if (this.splashClock <= 0) {
        this.splashClock = SPLASH_SOUND_GAP;
        c.audio.play('flame_splash', { position: wall.point, pitchJitter: 0.12 });
      }
      this.kill(f);
      return;
    }
    f.position.copy(wall.point).addScaledVector(wall.normal, 0.05);
    // Fire does not bounce: it spreads along whatever it hit and dies quicker.
    f.velocity.addScaledVector(wall.normal, -f.velocity.dot(wall.normal)).multiplyScalar(0.45);
    f.age += (f.life - f.age) * 0.3;
    if (this.scorchClock <= 0) {
      this.scorchClock = SCORCH_GAP;
      c.render.decals.add('scorch', wall.point, wall.normal, rand(0.5, 1), rand(0, 6.28));
    }
  }

  /** A glob landing: grows the patch it lands in, or lights a new one, putting out the oldest if the pool is full. */
  feed(point: THREE.Vector3, normal: THREE.Vector3, source: string, cosmetic = false, mix: Stream = PLAIN_STREAM): Patch {
    const t = mix.patch;
    let best: Patch | null = null;
    let bestD2 = Infinity;
    let free: Patch | null = null;
    let oldest = this.patches[0]!;
    for (const p of this.patches) {
      if (!p.live) {
        free ??= p;
        continue;
      }
      if (p.serial < oldest.serial) oldest = p;
      if (p.normal.dot(normal) < 0.7) continue;
      const maxD = t.merge + p.radius * 0.5;
      const d2 = p.position.distanceToSquared(point);
      if (d2 < bestD2 && d2 < maxD * maxD) {
        best = p;
        bestD2 = d2;
      }
    }
    if (best) {
      best.age = 0;
      // What lands on a pool is what it burns as from then on.
      best.mix = mix;
      best.radius = Math.min(Math.max(t.maxRadius, best.radius), best.radius + t.grow);
      // The player's own napalm on a friend's patch makes it one that burns.
      if (!cosmetic) {
        best.cosmetic = false;
        this.ctx.world?.objects?.fire?.spillFuel(point, normal, Math.min(2.4, best.radius), mix.fuel === FUEL.thermite ? 'thermite' : 'napalm', 0.65);
      }
      return best;
    }
    const p = free ?? oldest;
    if (!free) this.patchCount--;
    p.live = true;
    p.serial = ++this.patchSerial;
    p.position.copy(point);
    p.normal.copy(normal);
    p.radius = t.radius;
    p.age = 0;
    p.burnt = 0;
    p.mix = mix;
    p.source = source;
    p.cosmetic = cosmetic;
    this.patchCount++;
    this.ctx.render.decals.add('scorch', point, normal, rand(1.3, 1.8), rand(0, 6.28));
    if (!cosmetic) {
      this.ctx.world?.objects?.fire?.spillFuel(point, normal, t.radius, mix.fuel === FUEL.thermite ? 'thermite' : 'napalm', 0.75);
    }
    return p;
  }

  /** Water where it lies puts a pool of napalm out. Never thermite. */
  private soaked(p: Patch): boolean {
    const wet = p.mix.fuel === FUEL.thermite ? undefined : this.ctx.world?.objects?.wet;
    if (!wet?.at(p.position)) return false;
    wet.hiss(p.position, 0.7);
    return true;
  }

  private updatePatches(dt: number): void {
    const t = TUNING.napalm.patch;
    const tick = Math.floor((this.clock - dt) / t.tick) !== Math.floor(this.clock / t.tick);
    const thin = Math.min(1, PATCH_BUDGET / this.patchCount);
    const hasWorldFire = !!this.ctx.world?.objects?.fire;
    for (const p of this.patches) {
      if (!p.live) continue;
      p.age += dt * (t.life / p.mix.patch.life);
      if (p.age >= t.life || (tick && this.soaked(p))) {
        p.live = false;
        this.patchCount--;
        continue;
      }
      if (!hasWorldFire) {
        const heat = clamp((t.life - p.age) / t.fade);
        this.ctx.fx.napalm?.(p.position, p.normal, p.radius, heat * thin);
      }
      if (tick && !p.cosmetic) this.ignite(p);
      if (p.mix.fuel) this.fuelPatch(p, dt, tick, thin);
    }
  }

  /** Mod-specific pool behaviour: gel refuels world fire and burns thick; thermite fountains sparks, sizzles and brands on a co-op host. */
  private fuelPatch(p: Patch, dt: number, tick: boolean, thin: number): void {
    const t = TUNING.napalm.patch;
    const heat = clamp((t.life - p.age) / t.fade);
    const prev = p.burnt;
    p.burnt += dt;
    this.ctx.fx.kilnPatch?.(p.position, p.normal, p.radius, heat * thin, p.mix.fuel);
    if (p.mix.fuel === FUEL.gel && !p.cosmetic) {
      if (Math.floor(prev / KILN_MODS.gel.feedEvery) !== Math.floor(p.burnt / KILN_MODS.gel.feedEvery)) {
        refuel(this.ctx.world?.objects, p.position, p.normal, p.radius);
      }
    } else if (p.mix.fuel === FUEL.thermite) {
      sizzle(this.ctx.audio, p, p.position, heat * thin);
      if (this.sizzleClock <= 0 && heat > 0.15) {
        this.sizzleClock = SIZZLE_SOUND_GAP;
        this.ctx.audio.play('char_sizzle', { position: p.position, volume: 0.42 * heat, pitch: 1.28, pitchJitter: 0.14 });
      }
      if (p.cosmetic && tick && p.mix.burnRate > 1) this.brandNear(p.position, p.radius, p.mix.burnRate);
      if (!p.cosmetic && tick) {
        const spec = this.thermitePoolSpec;
        spec.radius = p.radius + KILN_MODS.thermite.vehicleReach;
        spec.damage = KILN_MODS.thermite.vehicleSear;
        const caught = this.ctx.enemies.vehicles?.blast(p.position, spec) ?? 0;
        if (caught > 0) this.ctx.fx.sparks(p.position, p.normal, 8, 0xffd27a);
      }
    }
  }

  /** Co-op host: a friend's thermite glob or pool hurries the fire on anyone it touches once their hit lit him. */
  private brandNear(at: THREE.Vector3, radius: number, rate: number): void {
    const n = this.ctx.enemies.query(at, radius + 2.6, this.nearby) || 0;
    const maxR = radius + BODY_RADIUS;
    const maxR2 = maxR * maxR;
    for (let i = 0; i < n; i++) {
      const e = this.nearby[i]!;
      if (!e.alive || e.burning <= 0) continue;
      this.head.copy(e.position);
      this.head.y += e.char.rig.height;
      closestOnSegment(at, e.position, this.head, this.near);
      if (this.near.distanceToSquared(at) > maxR2) continue;
      brand(e, rate);
    }
  }

  /** Gel holds longer on a walker; thermite brands his fire at `burnRate` and sears him for standing in the pool. */
  private igniteMix(e: EnemyInstance, p: Patch): void {
    const m = p.mix;
    if (m.walkSeconds > TUNING.kiln.burnSeconds) {
      this.ctx.enemies.afflict(e, 'burn', m.walkSeconds);
      if ('stickyBurn' in e && typeof (e as { stickyBurn?: number }).stickyBurn === 'number') {
        (e as { stickyBurn: number }).stickyBurn = Math.max((e as { stickyBurn: number }).stickyBurn, m.walkSeconds);
      }
    }
    if (m.burnRate > 1) brand(e, m.burnRate);
    if (m.sear > 0 && e.alive) {
      const o = this.combat.strikeOptions('fire', p.source);
      o.quiet = true;
      o.force = 0;
      this.combat.strike(e, this.near, p.normal, p.normal, undefined, undefined, m.sear, o);
    }
  }

  /** Gel coats a man the stream hits for longer; thermite brands his fire at `burnRate`. */
  private lickMix(e: EnemyInstance, m: Stream): void {
    if (m.coatSeconds > TUNING.napalm.coatSeconds) {
      this.ctx.enemies.afflict(e, 'burn', m.coatSeconds);
      if ('stickyBurn' in e && typeof (e as { stickyBurn?: number }).stickyBurn === 'number') {
        (e as { stickyBurn: number }).stickyBurn = Math.max((e as { stickyBurn: number }).stickyBurn, m.coatSeconds);
      }
    }
    if (m.burnRate > 1) brand(e, m.burnRate);
  }

  /** As the white phosphorus does: anyone standing in it catches fire, and burns on after he leaves. */
  private ignite(p: Patch): void {
    const n = this.ctx.enemies.query(p.position, p.radius + 2.6, this.nearby) || 0;
    const maxR = p.radius + BODY_RADIUS;
    const maxR2 = maxR * maxR;
    for (let i = 0; i < n; i++) {
      const e = this.nearby[i]!;
      if (!e.alive) continue;
      this.head.copy(e.position);
      this.head.y += e.char.rig.height;
      closestOnSegment(p.position, e.position, this.head, this.near);
      if (this.near.distanceToSquared(p.position) > maxR2) continue;
      this.ctx.enemies.afflict(e, 'burn', TUNING.kiln.burnSeconds, 'sticky');
      this.igniteMix(e, p);
    }
  }

  private lickEnemies(f: Flame): void {
    if (f.damage <= 0 || f.hitCount >= MAX_HITS) return;
    const c = this.ctx;
    const radius = this.radius(f);
    const n = c.enemies.query(f.position, radius + 2.6, this.nearby) || 0;
    const maxR = radius + BODY_RADIUS;
    const maxR2 = maxR * maxR;
    for (let i = 0; i < n && f.hitCount < MAX_HITS; i++) {
      const e = this.nearby[i]!;
      if (!e.alive || this.touched(f, e.uid)) continue;
      this.head.copy(e.position);
      this.head.y += e.char.rig.height;
      closestOnSegment(f.position, e.position, this.head, this.near);
      if (this.near.distanceToSquared(f.position) > maxR2) continue;
      f.hits[f.hitCount++] = e.uid;

      const o = this.combat.strikeOptions('fire', f.source);
      o.quiet = true;
      o.force = 1;
      this.dir.subVectors(this.near, f.position);
      if (this.dir.lengthSq() < 1e-6) this.dir.set(0, 1, 0);
      this.dir.normalize();
      const res = this.combat.strike(e, this.near, this.dir, this.dir, undefined, undefined, f.damage, o);
      f.damage *= BITE_DECAY;
      // Napalm sticks: a man the stream hits is coated in it.
      if (!res.blocked) c.enemies.afflict(e, 'burn', f.napalm ? TUNING.napalm.coatSeconds : TUNING.kiln.burnSeconds, 'direct');
      if (!res.blocked && f.napalm) this.lickMix(e, f.mix);
      if (this.markerClock <= 0 || toldKill(res)) {
        this.markerClock = MARKER_GAP;
        c.hud.hitMarker(toldKill(res) ? 'kill' : res.blocked ? 'armor' : 'body');
      }
    }
  }

  private touched(f: Flame, uid: number): boolean {
    for (let i = 0; i < f.hitCount; i++) if (f.hits[i] === uid) return true;
    return false;
  }

  private lickPlayer(f: Flame): void {
    if (f.damage <= 0) return;
    // Co-op host: an enemy's flame burns whichever player it reaches, not only the host's own.
    const everyone = this.ctx.coop?.world?.hostPlayers();
    if (!everyone) {
      this.lick(f, this.ctx.player);
      return;
    }
    for (let i = 0; i < everyone.length && f.live; i++) this.lick(f, everyone[i]!);
  }

  private lick(f: Flame, player: PlayerSystem): void {
    if (!player.alive) return;
    const reach = this.radius(f) + PLAYER_RADIUS;
    const hit = closestSegmentPoints(f.position, this.end.copy(f.position), player.position, player.eye);
    if (hit.dist2 > reach * reach) return;
    player.takeDamage({ amount: f.damage, from: f.position, type: 'fire', source: f.source });
    this.kill(f);
  }
}
