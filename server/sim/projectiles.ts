/**
 * Everything that flies and is not an instant ray (docs/proposals/pvp.md section 8.3): rockets, MGL grenades, frags,
 * satchel charges, stakes, the Gaff's harpoon, the Autoclave's arcs, howitzer and autocannon shells, vehicle cannon shells,
 * guided missiles, mortar bombs and aircraft bombs. The server owns every one of them, so a blast lands in the same place
 * for everybody.
 *
 * Each tick a projectile falls by its gravity, turns toward what it is locked on to if it homes, and is swept along the
 * step it is about to take: one ray against the solid world, one capsule a player, one box a vehicle. Whatever it meets
 * first is what it hit. A blast then hurts everyone inside its radius who can be seen from it, less with distance; a
 * player behind a wall or under a roof is not hurt. The kill belongs to whoever fired it.
 *
 * It asks the server for everything through `ProjectileHost`, so a test can run it on three plain objects.
 */
import { PVP_INSTAKILL_DAMAGE, type PvpWeaponStats } from '../../src/pvp/balance';
import type { PvpDamageSourceId, PvpHitZone, PvpTeam } from '../../src/pvp/types';
import type { HeadlessPhysics, HeadlessRayHit } from '../../src/world/kit/nullKit';
import { HIT_VOLUMES, type Vec3 } from './lagcomp';

export type ProjectileKind =
  | 'rocket' | 'missile' | 'mgl' | 'frag' | 'satchel' | 'stake' | 'harpoon' | 'arc' | 'shell' | 'cannon' | 'atgm' | 'mortar'
  | 'plasma' | 'bomb';

/** What a projectile does when it meets the world. */
export type WorldContact = 'detonate' | 'bounce' | 'stick' | 'stop';

export interface ProjectileSpec {
  kind: ProjectileKind;
  source: PvpDamageSourceId;
  /** A direct hit to the torso. */
  damage: number;
  headshotMult: number;
  limbMult: number;
  splashRadius: number;
  splashDamage: number;
  armorPiercing: boolean;
  /** A direct hit kills. */
  instakill: boolean;
  /** The share of its damage a vehicle takes. */
  vehicleMult: number;
  /** Metres a second as it leaves. */
  speed: number;
  /** Metres a second squared, downward. */
  gravity: number;
  /** Its own half width, added to whatever it is tested against. */
  radius: number;
  /** Seconds before it is removed, exploded or not. */
  lifeSec: number;
  /** Seconds before it goes off by itself. 0: no fuse. */
  fuseSec: number;
  onWorld: WorldContact;
  /** Goes off only when its owner says so (`detonateRemote`). */
  remote: boolean;
  /** Radians a second it can turn toward its lock. 0: it does not home. */
  homingTurn: number;
  /** A bullet can set it off in the air. */
  shootable: boolean;
  /** Everything from outside the weapon that multiplies its damage: Overcharge, an implant. */
  damageMult: number;
  /** Fired by a streak in the air: a kill with it is worth less streak score. */
  aerial: boolean;
}

interface KindDef { gravity: number; lifeSec: number; fuseSec: number; onWorld: WorldContact; radius: number; remote: boolean; homingTurn: number; shootable: boolean }

/** How each kind flies. Speed and damage come from the weapon. */
export const PROJECTILE_KINDS: Readonly<Record<ProjectileKind, KindDef>> = {
  rocket: { gravity: 0, lifeSec: 6, fuseSec: 0, onWorld: 'detonate', radius: 0.15, remote: false, homingTurn: 0, shootable: false },
  missile: { gravity: 0, lifeSec: 6, fuseSec: 0, onWorld: 'detonate', radius: 0.15, remote: false, homingTurn: 3.5, shootable: true },
  mgl: { gravity: 16, lifeSec: 6, fuseSec: 0, onWorld: 'detonate', radius: 0.1, remote: false, homingTurn: 0, shootable: false },
  frag: { gravity: 19, lifeSec: 8, fuseSec: 3, onWorld: 'bounce', radius: 0.1, remote: false, homingTurn: 0, shootable: true },
  satchel: { gravity: 19, lifeSec: 60, fuseSec: 0, onWorld: 'stick', radius: 0.12, remote: true, homingTurn: 0, shootable: true },
  stake: { gravity: 3, lifeSec: 3, fuseSec: 0, onWorld: 'stop', radius: 0.06, remote: false, homingTurn: 0, shootable: false },
  harpoon: { gravity: 4, lifeSec: 2.5, fuseSec: 0, onWorld: 'stop', radius: 0.08, remote: false, homingTurn: 0, shootable: false },
  arc: { gravity: 0, lifeSec: 0.3, fuseSec: 0, onWorld: 'stop', radius: 0.25, remote: false, homingTurn: 0, shootable: false },
  shell: { gravity: 9, lifeSec: 8, fuseSec: 0, onWorld: 'detonate', radius: 0.15, remote: false, homingTurn: 0, shootable: false },
  cannon: { gravity: 4, lifeSec: 6, fuseSec: 0, onWorld: 'detonate', radius: 0.15, remote: false, homingTurn: 0, shootable: false },
  atgm: { gravity: 0, lifeSec: 8, fuseSec: 0, onWorld: 'detonate', radius: 0.18, remote: false, homingTurn: 2, shootable: true },
  mortar: { gravity: 16, lifeSec: 10, fuseSec: 0, onWorld: 'detonate', radius: 0.12, remote: false, homingTurn: 0, shootable: false },
  plasma: { gravity: 0, lifeSec: 4, fuseSec: 0, onWorld: 'detonate', radius: 0.2, remote: false, homingTurn: 0, shootable: false },
  bomb: { gravity: 22, lifeSec: 14, fuseSec: 0, onWorld: 'detonate', radius: 0.3, remote: false, homingTurn: 0, shootable: false },
};

/** A projectile of `kind` that does what the weapon row `stats` says. `over` changes any of it. */
export function projectileSpec(kind: ProjectileKind, source: PvpDamageSourceId, stats: PvpWeaponStats, over: Partial<ProjectileSpec> = {}): ProjectileSpec {
  const k = PROJECTILE_KINDS[kind];
  return {
    kind, source, damage: stats.damage, headshotMult: stats.headshotMult, limbMult: stats.limbMult, splashRadius: stats.splashRadius,
    splashDamage: stats.splashDamage, armorPiercing: stats.armorPiercing, instakill: stats.instakill, vehicleMult: stats.vehicleMult,
    speed: stats.projectileSpeed, gravity: k.gravity, radius: k.radius, lifeSec: k.lifeSec, fuseSec: k.fuseSec, onWorld: k.onWorld,
    remote: k.remote, homingTurn: k.homingTurn, shootable: k.shootable, damageMult: 1, aerial: false, ...over,
  };
}

export interface Projectile {
  id: number;
  spec: ProjectileSpec;
  /** `PVP_NO_SLOT` (255) when the world fired it. */
  ownerSlot: number;
  ownerTeam: PvpTeam;
  /** The vehicle it was fired from, which it never hits, or -1. */
  ownerVehicle: number;
  /** The shot that made it: HIT_CONFIRM names it. */
  seq: number;
  pos: Vec3;
  vel: Vec3;
  ageSec: number;
  fuseLeftSec: number;
  /** Lying on or stuck to the world. */
  stuck: boolean;
  /** What it homes on: a player's slot, a vehicle's id, or -1 each. */
  lockSlot: number;
  lockVehicle: number;
  dead: boolean;
}

export interface ProjectileTarget {
  readonly slot: number;
  readonly team: PvpTeam;
  readonly alive: boolean;
  /** The floor under the feet. */
  readonly pos: readonly number[];
  readonly crouch: boolean;
  readonly vehicleSlot: number;
}

export interface ProjectileDamage {
  /** The slot that fired it, or 255. */
  attacker: number;
  source: PvpDamageSourceId;
  zone: PvpHitZone;
  armorPiercing: boolean;
  /** A blast, not a direct hit. */
  splash: boolean;
  point: Vec3;
  /** The way the victim is thrown. */
  dir: Vec3;
  seq: number;
  aerial: boolean;
}

export interface VehicleContact { id: number; dist: number }

export interface ProjectileHost {
  /** Null in a test with no map: nothing is ever in the way. */
  readonly physics: HeadlessPhysics | null;
  targets(): Iterable<ProjectileTarget>;
  damagePlayer(slot: number, amount: number, info: ProjectileDamage): void;
  /** The first vehicle along a step, if any. `ignore` is the vehicle the round came from. */
  vehicleSweep?(from: Vec3, dir: Vec3, dist: number, ignore: number): VehicleContact | null;
  /** Every vehicle within `radius` of a blast, with how far its hull is from the centre. */
  vehiclesNear?(center: Vec3, radius: number): VehicleContact[];
  damageVehicle?(id: number, amount: number, info: ProjectileDamage): void;
  /** Where a locked target is now, or null if the lock is lost (the target died, or switched on a Signal Jammer). */
  lockPoint?(p: Projectile): Vec3 | null;
  /** Called when a projectile lands a direct hit on a player or a vehicle: the Gaff boards the vehicle from here. */
  onDirectHit?(p: Projectile, what: 'player' | 'vehicle', id: number, point: Vec3): void;
  /**
   * The share of a blast one player takes from another's. Unset: the whole of it for an enemy, half for the one who
   * fired it (a rocket jump costs something), none for a team mate.
   */
  blastShare?(ownerSlot: number, ownerTeam: PvpTeam, victim: ProjectileTarget): number;
}

export interface BlastSpec {
  radius: number;
  damage: number;
  source: PvpDamageSourceId;
  ownerSlot: number;
  ownerTeam: PvpTeam;
  armorPiercing?: boolean;
  vehicleMult?: number;
  seq?: number;
  aerial?: boolean;
  /** A vehicle the blast leaves alone: the one the round hit directly, already paid in full. */
  skipVehicle?: number;
}

/** No more than this many in flight at once. The oldest goes when one more is fired. */
export const MAX_PROJECTILES = 512;
const NO_OWNER = 255;
/** A body, for a projectile: one upright capsule from the shins to the head. */
const BODY = { y0: 0.35, y1: 1.5, radius: 0.36 } as const;
/** A bounce keeps this share of the speed. */
const RESTITUTION = 0.42;

function defaultShare(ownerSlot: number, ownerTeam: PvpTeam, victim: ProjectileTarget): number {
  if (victim.slot === ownerSlot) return 0.5;
  if (ownerTeam !== 0 && victim.team === ownerTeam) return 0;
  return 1;
}

/** Metres along a unit ray to an upright capsule, or -1. */
function rayCapsule(o: Vec3, d: Vec3, cx: number, cz: number, y0: number, y1: number, r: number, max: number): number {
  // Closest approach of the ray to the capsule's axis, by sampling the two cases that matter: the side and the ends.
  const mx = o[0] - cx, mz = o[2] - cz;
  const a = d[0] * d[0] + d[2] * d[2];
  let best = -1;
  if (a > 1e-9) {
    const b = mx * d[0] + mz * d[2];
    const c = mx * mx + mz * mz - r * r;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = c <= 0 ? 0 : (-b - Math.sqrt(disc)) / a;
      if (t >= 0 && t <= max) {
        const y = o[1] + d[1] * t;
        if (y >= y0 && y <= y1) best = t;
      }
    }
  } else if (mx * mx + mz * mz <= r * r) {
    // Straight down (a bomb): it meets the top of the capsule, or is already inside it.
    if (o[1] >= y0 && o[1] <= y1) return 0;
    const t = d[1] < 0 ? (o[1] - y1) / -d[1] : (y0 - o[1]) / d[1];
    if (t >= 0 && t <= max) return t;
  }
  for (const y of [y0, y1]) {
    const sx = o[0] - cx, sy = o[1] - y, sz = o[2] - cz;
    const b = sx * d[0] + sy * d[1] + sz * d[2];
    const c = sx * sx + sy * sy + sz * sz - r * r;
    if (c <= 0) return 0;
    if (b > 0) continue;
    const disc = b * b - c;
    if (disc < 0) continue;
    const t = -b - Math.sqrt(disc);
    if (t >= 0 && t <= max && (best < 0 || t < best)) best = t;
  }
  return best;
}

export class ProjectileSystem {
  readonly active: Projectile[] = [];
  /** Blasts so far, for a test and for the server's stats. */
  explosions = 0;
  private nextId = 1;
  private readonly hitScratch: HeadlessRayHit = { hit: false, dist: 0, point: { x: 0, y: 0, z: 0 }, normal: { x: 0, y: 0, z: 0 }, colliderHandle: 0 };
  private readonly o = { x: 0, y: 0, z: 0 };
  private readonly d = { x: 0, y: 0, z: 0 };
  private readonly a = { x: 0, y: 0, z: 0 };
  private readonly b = { x: 0, y: 0, z: 0 };

  constructor(private readonly host: ProjectileHost) {}

  /** Fires one. `dir` need not be unit length; `inherit` is the velocity of whatever fired it (a bomb keeps the aircraft's). */
  spawn(
    spec: ProjectileSpec, origin: readonly number[], dir: readonly number[], ownerSlot: number, ownerTeam: PvpTeam,
    opts: { seq?: number; ownerVehicle?: number; inherit?: readonly number[]; lockSlot?: number; lockVehicle?: number } = {},
  ): Projectile {
    const len = Math.hypot(dir[0]!, dir[1]!, dir[2]!) || 1;
    const p: Projectile = {
      id: this.nextId++, spec, ownerSlot, ownerTeam, ownerVehicle: opts.ownerVehicle ?? -1, seq: opts.seq ?? 0,
      pos: [origin[0]!, origin[1]!, origin[2]!],
      vel: [
        dir[0]! / len * spec.speed + (opts.inherit?.[0] ?? 0), dir[1]! / len * spec.speed + (opts.inherit?.[1] ?? 0),
        dir[2]! / len * spec.speed + (opts.inherit?.[2] ?? 0),
      ],
      ageSec: 0, fuseLeftSec: spec.fuseSec, stuck: false, lockSlot: opts.lockSlot ?? -1, lockVehicle: opts.lockVehicle ?? -1, dead: false,
    };
    if (this.nextId > 0xffffff) this.nextId = 1;
    if (this.active.length >= MAX_PROJECTILES) this.active.shift();
    this.active.push(p);
    return p;
  }

  get(id: number): Projectile | null {
    return this.active.find(p => p.id === id && !p.dead) ?? null;
  }

  clear(): void {
    this.active.length = 0;
  }

  /** One tick for everything in flight. */
  step(dtSec: number): void {
    const list = this.active;
    // A blast can fire more (a chain of satchels): only what was in flight at the start of the tick is stepped.
    const n = list.length;
    for (let i = 0; i < n; i++) {
      const p = list[i]!;
      if (!p.dead) this.stepOne(p, dtSec);
    }
    let keep = 0;
    for (let i = 0; i < list.length; i++) if (!list[i]!.dead) list[keep++] = list[i]!;
    list.length = keep;
  }

  private stepOne(p: Projectile, dt: number): void {
    const s = p.spec;
    p.ageSec += dt;
    if (s.fuseSec > 0) {
      p.fuseLeftSec -= dt;
      if (p.fuseLeftSec <= 0) return this.detonate(p);
    }
    if (p.ageSec >= s.lifeSec) {
      // An explosive that never met anything still goes off at the end of its flight; a charge left lying just fizzles.
      if (s.splashRadius > 0 && !s.remote && !p.stuck) return this.detonate(p);
      p.dead = true;
      return;
    }
    if (p.stuck) return;

    if (s.homingTurn > 0 && (p.lockSlot >= 0 || p.lockVehicle >= 0)) this.steer(p, dt);
    p.vel[1] -= s.gravity * dt;
    const speed = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);
    if (speed < 1e-4) return;
    const dir: Vec3 = [p.vel[0] / speed, p.vel[1] / speed, p.vel[2] / speed];
    const step = speed * dt;

    // The world, the players and the vehicles along this step. The nearest of them is what it hit.
    let best = step, what: 'none' | 'world' | 'player' | 'vehicle' = 'none', hitId = -1;
    let nx = 0, ny = 1, nz = 0;
    const physics = this.host.physics;
    if (physics) {
      const o = this.o, d = this.d;
      o.x = p.pos[0]; o.y = p.pos[1]; o.z = p.pos[2];
      d.x = dir[0]; d.y = dir[1]; d.z = dir[2];
      const hit = physics.castRay(o, d, step, undefined, this.hitScratch);
      if (hit && hit.dist <= best) { best = hit.dist; what = 'world'; nx = hit.normal.x; ny = hit.normal.y; nz = hit.normal.z; }
    }
    for (const t of this.host.targets()) {
      if (!t.alive || t.slot === p.ownerSlot || t.vehicleSlot >= 0) continue;
      // No friendly fire: a round passes a team mate and bursts on what is behind them.
      if (p.ownerTeam !== 0 && t.team === p.ownerTeam) continue;
      const k = t.crouch ? HIT_VOLUMES.crouchScale : 1;
      const at = rayCapsule(p.pos, dir, t.pos[0]!, t.pos[2]!, t.pos[1]! + BODY.y0 * k, t.pos[1]! + BODY.y1 * k, BODY.radius + s.radius, best);
      if (at >= 0 && at <= best) { best = at; what = 'player'; hitId = t.slot; }
    }
    const vehicle = this.host.vehicleSweep?.(p.pos, dir, best, p.ownerVehicle);
    if (vehicle && vehicle.dist <= best) { best = vehicle.dist; what = 'vehicle'; hitId = vehicle.id; }

    if (what === 'none') {
      p.pos[0] += dir[0] * step; p.pos[1] += dir[1] * step; p.pos[2] += dir[2] * step;
      return;
    }
    const point: Vec3 = [p.pos[0] + dir[0] * best, p.pos[1] + dir[1] * best, p.pos[2] + dir[2] * best];
    if (what === 'world') {
      if (s.onWorld === 'bounce') {
        const dot = p.vel[0] * nx + p.vel[1] * ny + p.vel[2] * nz;
        p.vel[0] = (p.vel[0] - 2 * dot * nx) * RESTITUTION;
        p.vel[1] = (p.vel[1] - 2 * dot * ny) * RESTITUTION;
        p.vel[2] = (p.vel[2] - 2 * dot * nz) * RESTITUTION;
        p.pos[0] = point[0] + nx * 0.03; p.pos[1] = point[1] + ny * 0.03; p.pos[2] = point[2] + nz * 0.03;
        // Too slow to bounce again: it lies where it is until the fuse runs out.
        if (Math.hypot(p.vel[0], p.vel[1], p.vel[2]) < 1.2) { p.stuck = true; p.vel[0] = p.vel[1] = p.vel[2] = 0; }
        return;
      }
      p.pos[0] = point[0] + nx * 0.06; p.pos[1] = point[1] + ny * 0.06; p.pos[2] = point[2] + nz * 0.06;
      if (s.onWorld === 'stick') { p.stuck = true; p.vel[0] = p.vel[1] = p.vel[2] = 0; return; }
      if (s.onWorld === 'stop') { p.dead = true; return; }
      return this.detonate(p);
    }

    const info: ProjectileDamage = {
      attacker: p.ownerSlot, source: s.source, zone: 'torso', armorPiercing: s.armorPiercing, splash: false, point, dir, seq: p.seq, aerial: s.aerial,
    };
    // Back off the surface a little, so the blast is not started inside what was hit.
    p.pos[0] = point[0] - dir[0] * 0.1; p.pos[1] = point[1] - dir[1] * 0.1; p.pos[2] = point[2] - dir[2] * 0.1;
    if (what === 'player' && (s.fuseSec > 0 || s.remote)) {
      // A grenade or a charge that strikes somebody thuds off them and drops: it goes off on its fuse, or its owner's word.
      p.vel[0] *= -0.15; p.vel[1] = Math.min(p.vel[1], 0) * 0.3; p.vel[2] *= -0.15;
      return;
    }
    if (what === 'player') {
      let victim: ProjectileTarget | null = null;
      for (const t of this.host.targets()) if (t.slot === hitId) { victim = t; break; }
      if (victim) {
        const k = victim.crouch ? HIT_VOLUMES.crouchScale : 1;
        const h = (point[1] - victim.pos[1]!) / k;
        info.zone = h >= 1.38 ? 'head' : h < 0.62 ? 'limb' : 'torso';
        const zone = info.zone === 'head' ? s.headshotMult : info.zone === 'limb' ? s.limbMult : 1;
        const amount = s.instakill ? PVP_INSTAKILL_DAMAGE : s.damage * zone * s.damageMult;
        if (amount > 0) this.host.damagePlayer(hitId, amount, info);
        this.host.onDirectHit?.(p, 'player', hitId, point);
      }
      p.dead = true;
      if (s.splashRadius > 0) this.explodeAt(p.pos, this.blastOf(p));
      return;
    }
    // A vehicle: the direct hit in full, then the blast for whoever stands beside it.
    const amount = (s.instakill ? Math.max(s.damage, 600) : s.damage) * s.vehicleMult * s.damageMult;
    if (amount > 0) this.host.damageVehicle?.(hitId, amount, info);
    this.host.onDirectHit?.(p, 'vehicle', hitId, point);
    p.dead = true;
    if (s.splashRadius > 0) this.explodeAt(p.pos, { ...this.blastOf(p), skipVehicle: hitId });
  }

  private steer(p: Projectile, dt: number): void {
    const to = this.host.lockPoint?.(p);
    if (!to) { p.lockSlot = -1; p.lockVehicle = -1; return; }
    const speed = Math.hypot(p.vel[0], p.vel[1], p.vel[2]);
    if (speed < 1e-4) return;
    const wx = to[0] - p.pos[0], wy = to[1] - p.pos[1], wz = to[2] - p.pos[2];
    const wl = Math.hypot(wx, wy, wz);
    if (wl < 1e-3) return;
    const cx = p.vel[0] / speed, cy = p.vel[1] / speed, cz = p.vel[2] / speed;
    const tx = wx / wl, ty = wy / wl, tz = wz / wl;
    const angle = Math.acos(Math.min(1, Math.max(-1, cx * tx + cy * ty + cz * tz)));
    // Past a right angle the target is behind it: the lock is lost and it flies on.
    if (angle > Math.PI * 0.55) { p.lockSlot = -1; p.lockVehicle = -1; return; }
    const k = angle < 1e-4 ? 1 : Math.min(1, p.spec.homingTurn * dt / angle);
    const mx = cx + (tx - cx) * k, my = cy + (ty - cy) * k, mz = cz + (tz - cz) * k;
    const ml = Math.hypot(mx, my, mz) || 1;
    p.vel[0] = mx / ml * speed; p.vel[1] = my / ml * speed; p.vel[2] = mz / ml * speed;
  }

  private blastOf(p: Projectile): BlastSpec {
    const s = p.spec;
    return {
      radius: s.splashRadius, damage: s.splashDamage * s.damageMult, source: s.source, ownerSlot: p.ownerSlot, ownerTeam: p.ownerTeam,
      armorPiercing: false, vehicleMult: s.vehicleMult, seq: p.seq, aerial: s.aerial,
    };
  }

  /** Sets a projectile off where it is. With `by`, the blast is that player's: they shot it out of the air. */
  detonate(p: Projectile, by?: { slot: number; team: PvpTeam }): void {
    if (p.dead) return;
    p.dead = true;
    if (p.spec.splashRadius <= 0) return;
    const blast = this.blastOf(p);
    if (by) { blast.ownerSlot = by.slot; blast.ownerTeam = by.team; }
    this.explodeAt(p.pos, blast);
  }

  /** The owner's remote charges, all of them, now. Returns how many went off. */
  detonateRemote(ownerSlot: number): number {
    let n = 0;
    for (const p of [...this.active]) {
      if (p.dead || !p.spec.remote || p.ownerSlot !== ownerSlot) continue;
      this.detonate(p);
      n++;
    }
    return n;
  }

  /** A player died or left: their remote charges are removed without going off. Everything else of theirs flies on. */
  ownerGone(ownerSlot: number): void {
    for (const p of this.active) if (p.spec.remote && p.ownerSlot === ownerSlot) p.dead = true;
  }

  /** The first thing in flight a bullet would set off along this ray, or null. */
  rayHit(origin: readonly number[], dir: readonly number[], range: number): { projectile: Projectile; dist: number } | null {
    let best: Projectile | null = null, bestDist = range;
    for (const p of this.active) {
      if (p.dead || !p.spec.shootable) continue;
      const mx = origin[0]! - p.pos[0], my = origin[1]! - p.pos[1], mz = origin[2]! - p.pos[2];
      const b = mx * dir[0]! + my * dir[1]! + mz * dir[2]!;
      const c = mx * mx + my * my + mz * mz - 0.3 * 0.3;
      if (c > 0 && b > 0) continue;
      const disc = b * b - c;
      if (disc < 0) continue;
      const t = Math.max(0, -b - Math.sqrt(disc));
      if (t < bestDist) { bestDist = t; best = p; }
    }
    return best ? { projectile: best, dist: bestDist } : null;
  }

  /** The nearest live frag within `radius`, for a throw back. */
  nearestFrag(pos: readonly number[], radius: number): Projectile | null {
    let best: Projectile | null = null, bestD = radius;
    for (const p of this.active) {
      if (p.dead || p.spec.kind !== 'frag') continue;
      const d = Math.hypot(p.pos[0] - pos[0]!, p.pos[1] - pos[1]!, p.pos[2] - pos[2]!);
      if (d <= bestD) { bestD = d; best = p; }
    }
    return best;
  }

  /**
   * A blast at `center`: every living player within `radius` who can be seen from it is hurt, most at the centre and
   * nothing at the edge. Sight is tried to the chest, the head and the shins, so a player half behind cover is still
   * hurt and one wholly behind it, or under a roof the bomb burst on, is not. Vehicles in reach take their share.
   * Returns how many players it hurt.
   */
  explodeAt(center: readonly number[], blast: BlastSpec): number {
    this.explosions++;
    if (!(blast.radius > 0) || !(blast.damage > 0)) return 0;
    const host = this.host;
    const physics = host.physics;
    const c: Vec3 = [center[0]!, center[1]!, center[2]!];
    const a = this.a, b = this.b;
    a.x = c[0]; a.y = c[1]; a.z = c[2];
    let hurt = 0;
    // Collected first: hurting a player may add or remove others (a chain reaction), and the list must not shift under us.
    const hits: { slot: number; amount: number; dir: Vec3; point: Vec3 }[] = [];
    for (const t of host.targets()) {
      if (!t.alive) continue;
      const share = (host.blastShare ?? defaultShare)(blast.ownerSlot, blast.ownerTeam, t);
      if (share <= 0) continue;
      const k = t.crouch ? HIT_VOLUMES.crouchScale : 1;
      const px = t.pos[0]!, py = t.pos[1]! + 0.9 * k, pz = t.pos[2]!;
      const raw = Math.hypot(px - c[0], py - c[1], pz - c[2]);
      const dist = Math.max(0, raw - BODY.radius);
      if (dist >= blast.radius) continue;
      if (physics) {
        let seen = false;
        for (const h of [0.9 * k, 1.55 * k, 0.25]) {
          b.x = px; b.y = t.pos[1]! + h; b.z = pz;
          if (physics.hasLineOfSight(a, b)) { seen = true; break; }
        }
        if (!seen) continue;
      }
      const amount = blast.damage * (1 - dist / blast.radius) * share;
      if (amount <= 0) continue;
      const dir: Vec3 = raw > 1e-3 ? [(px - c[0]) / raw, (py - c[1]) / raw, (pz - c[2]) / raw] : [0, 1, 0];
      hits.push({ slot: t.slot, amount, dir, point: [px, py, pz] });
    }
    for (const h of hits) {
      host.damagePlayer(h.slot, h.amount, {
        attacker: blast.ownerSlot, source: blast.source, zone: 'torso', armorPiercing: blast.armorPiercing ?? false, splash: true,
        point: h.point, dir: h.dir, seq: blast.seq ?? 0, aerial: blast.aerial ?? false,
      });
      hurt++;
    }
    if (host.vehiclesNear && host.damageVehicle) {
      for (const v of host.vehiclesNear(c, blast.radius)) {
        if (v.id === blast.skipVehicle || v.dist >= blast.radius) continue;
        const amount = blast.damage * (1 - v.dist / blast.radius) * (blast.vehicleMult ?? 1);
        if (amount <= 0) continue;
        host.damageVehicle(v.id, amount, {
          attacker: blast.ownerSlot, source: blast.source, zone: 'torso', armorPiercing: false, splash: true, point: c, dir: [0, 0, 0],
          seq: blast.seq ?? 0, aerial: blast.aerial ?? false,
        });
      }
    }
    return hurt;
  }
}

export { NO_OWNER as PROJECTILE_NO_OWNER };
