/**
 * The Mattock's shot, as the player fires it (Weapons.ts `shootGun` calls in here; the rules and numbers are weapons/mattock.ts):
 *
 * - `bleed`: at the shot, takes the player's momentum instead of shoving them, and `hold` keeps forward speed down a moment after
 *   a shot on the ground.
 * - `plan`: draws the pull's pellet directions in the order the co-op seed gives them, and traces each one first, so every
 *   pellet knows how far its body stands and how many of the pull's pellets that body takes.
 * - `aim`: sets one pellet's push and spin from that: push by distance on every pellet, spin once a body, only on a body
 *   enough pellets reach, falling to nothing at range; and its damage, cut so the pull puts no more than `PULL_CAP` into one
 *   body (the wall's forty pellets clear a crowd, never 1,360 into one man); past `FRESH_CORPSE_PELLETS` into bodies the
 *   pull has already killed, it passes their corpses by.
 * - `after`: what a rubber round or a flash shell does once its ray has landed.
 */
import * as THREE from 'three';
import { CG, type Ctx, type PlayerSystem } from '../core/contracts';
import type { EnemyInstance, ShotResult, ShotSpec } from '../core/gameplay';
import { lerp, randomInSpread, type Ellipse } from '../core/math';
import { MOVE } from '../player/tuning';
import { TUNING, WEAPONS, type WeaponDef } from './data';
import { inMove } from './handling';
import { BLEED, FLASH, FLING, RUBBER, SLUG, bleedBonus, flingAt, flingForce, flingTorque, groundCapAt, inBowlingLane, pathDistance, pelletShare, pullCapOf, rumbleAt, spinNeeds } from './mattock';

/**
 * Pellets a pull is planned for: the flechette load's 140 darts with a pellet perk's triple on top. Past it, pellets push as
 * at range and take no share of `PULL_CAP`.
 */
const MAX = 448;
/**
 * The wall's budget: at most this many of a pull's pellets mark a body the same pull has just killed (Combat `hitCorpses`, a
 * quarter of a crowd blast's cost: blood soak, wounds, pushes). The rest go on through him to whoever is behind. 12 is the
 * most the old 13 pellets could put into a fresh corpse, so a man shot point blank is shredded and thrown as he was.
 */
const FRESH_CORPSE_PELLETS = 12;
/** A point-blank kill bursts the body this often, a pellet (the Hyper Mag's `gib`). */
const POINT_BLANK_GIB = 0.08;
const UP = new THREE.Vector3(0, 1, 0);

type Mover = Pick<PlayerSystem, 'velocity' | 'grounded' | 'sliding' | 'modifiers' | 'forward'>
  & Partial<Pick<PlayerSystem, 'dashing' | 'wallRunning' | 'mantling' | 'vaulting' | 'slamming'>>;

/** The white burst of a flash shell at `at`: what the shooter and every watcher see and hear. */
export function flashBurst(ctx: Ctx, at: THREE.Vector3, normal?: THREE.Vector3): void {
  ctx.render.lights.flash(at, 0xffffff, 18, 12, 0.25);
  ctx.audio.play('grenade_explode', { position: at, pitch: 1.6, volume: 0.8 });
  const n = normal ?? UP;
  ctx.fx.ring(at, n, 0xf4f8ff, 2.4);
  ctx.fx.sparks(at, n, 18, 0xffffff);
  ctx.fx.smoke(at, 0xe8ecef, 1.1, 1.6);
}

export class MattockFire {
  /** Seconds since the last shot that held forward speed down on the ground. */
  groundSince = 99;
  /** What the last bleed took, m/s, and what it adds to this pull's fling. */
  taken = 0;
  private bonusTorque = 0;
  private bonusPush = 1;
  private readonly dirs = Array.from({ length: MAX }, () => new THREE.Vector3());
  private readonly targets: (EnemyInstance | null)[] = new Array<EnemyInstance | null>(MAX).fill(null);
  private readonly dist = new Float32Array(MAX);
  /** The bodies this pull reaches, the pellets each takes, and whether it has had its spin. */
  private readonly bodies: EnemyInstance[] = [];
  private readonly counts: number[] = [];
  private readonly spun: boolean[] = [];
  private planned = 0;
  /** The pull's damage a pellet before the cap, read off the shot at its first pellet. */
  private damage = 0;
  /** Pellets of this pull sent into a body it has already killed (`FRESH_CORPSE_PELLETS`). */
  private intoDead = 0;
  private readonly flat = new THREE.Vector3();
  private readonly found: EnemyInstance[] = [];


  constructor(private readonly ctx: Ctx) {}

  /** The shot's rumble on the camera (`RUMBLE`): seconds since it started, its scale, and the offset already given. */
  private rumbleT = 99;
  private rumbleScale = 0;
  private rumbleLast = 0;

  /** Starts the rumble, scaled by the row's shake against the plain gun's (the brake halves it). */
  rumble(def: WeaponDef): void {
    this.rumbleT = 0;
    this.rumbleScale = def.shake / WEAPONS.mattock.shake;
    this.rumbleLast = 0;
  }

  /** Every frame: the rumble's change since last frame goes onto the camera's kick spring, which takes it back. */
  tickRumble(dt: number): void {
    if (this.rumbleT >= 1) return;
    this.rumbleT += dt;
    const off = rumbleAt(this.rumbleT, this.rumbleScale);
    this.ctx.camera.kick(off - this.rumbleLast, 0, 0);
    this.rumbleLast = off;
  }

  reset(): void {
    this.rumbleT = 99;
    this.rumbleLast = 0;
    this.groundSince = 99;
    this.taken = 0;
    this.bonusTorque = 0;
    this.bonusPush = 1;
  }

  /**
   * The shot never shoves the player. On the ground (and not in a dash, slide or other move) forward speed past
   * `BLEED.groundCap` of run speed is taken, and `hold` keeps it under a cap that eases back. In the air `BLEED.air` of the
   * speed along the aim is taken, when the player is moving toward the aim. Returns the m/s taken.
   */
  bleed(p: Mover): number {
    const v = p.velocity;
    const f = p.forward;
    let taken = 0;
    if (p.grounded) {
      if (!inMove(p)) {
        const flat = this.flat.set(f.x, 0, f.z);
        if (flat.lengthSq() > 1e-6) {
          flat.normalize();
          const cap = BLEED.groundCap * MOVE.runSpeed * p.modifiers.speed;
          const along = v.x * flat.x + v.z * flat.z;
          if (along > cap) {
            taken = along - cap;
            v.x -= flat.x * taken;
            v.z -= flat.z * taken;
          }
        }
        this.groundSince = 0;
      }
    } else if (!(p.dashing || p.wallRunning || p.mantling)) {
      const along = v.dot(f);
      if (along > 0) {
        taken = along * BLEED.air;
        v.addScaledVector(f, -taken);
      }
    }
    this.taken = taken;
    const b = bleedBonus(taken);
    this.bonusTorque = b.torque;
    this.bonusPush = b.push;
    return taken;
  }

  /** The slug's push back: `SLUG.push` m/s against the aim, level. In a dash, wall run or mantle the move keeps its speed. */
  push(p: Mover): void {
    if (!p.grounded || inMove(p)) return;
    const flat = this.flat.set(p.forward.x, 0, p.forward.z);
    if (flat.lengthSq() < 1e-6) return;
    flat.normalize();
    p.velocity.x -= flat.x * SLUG.push;
    p.velocity.z -= flat.z * SLUG.push;
  }

  /** Every frame: forward speed on the ground stays under the easing cap for `BLEED.groundHold` s after a shot. */
  hold(dt: number, p: Mover): void {
    if (this.groundSince >= BLEED.groundHold) return;
    this.groundSince += dt;
    if (!p.grounded || inMove(p)) return;
    const flat = this.flat.set(p.forward.x, 0, p.forward.z);
    if (flat.lengthSq() < 1e-6) return;
    flat.normalize();
    // The legs win back `groundAccel` between two clamps, so the clamp sits half of that under the cap (handling.ts does the same).
    const cap = groundCapAt(this.groundSince) * MOVE.runSpeed * p.modifiers.speed - MOVE.groundAccel * dt * 0.5;
    const v = p.velocity;
    const along = v.x * flat.x + v.z * flat.z;
    if (along > cap && cap > 0) {
      v.x -= flat.x * (along - cap);
      v.z -= flat.z * (along - cap);
    }
  }

  /**
   * Draws `pellets` directions about `fwd` (in the order `random` gives them, as the co-op watchers draw them; in `ellipse`, the
   * duckbill's, when one is fitted) and traces each:
   * the living body it meets first, if no wall is nearer, and how far; or how far to a corpse or the wall. Returns how many were
   * planned; `dir(i)` is each one's direction.
   */
  plan(eye: THREE.Vector3, fwd: THREE.Vector3, cone: number, random: () => number, pellets: number, ellipse?: Ellipse): number {
    const c = this.ctx;
    const n = Math.min(pellets, MAX);
    this.bodies.length = this.counts.length = this.spun.length = 0;
    for (let i = 0; i < n; i++) {
      const d = cone > 0 ? randomInSpread(fwd, cone, ellipse, this.dirs[i]!, random) : this.dirs[i]!.copy(fwd);
      let target: EnemyInstance | null = null;
      let far: number = FLING.far + 10;
      const hit = c.enemies.raycast(eye, d, far);
      if (hit) {
        const wall = c.physics.raycast(eye, d, hit.distance, CG.World);
        if (!wall) {
          target = hit.enemy;
          far = hit.distance;
        } else far = wall.distance;
      }
      if (!target) {
        const wall = c.physics.raycast(eye, d, far, CG.World);
        if (wall) far = wall.distance;
        const corpse = c.gore.raycastCorpses?.(eye, d, far);
        if (corpse) far = corpse.distance;
      }
      this.targets[i] = target;
      this.dist[i] = far;
      if (target) {
        let k = this.bodies.indexOf(target);
        if (k < 0) {
          k = this.bodies.length;
          this.bodies.push(target);
          this.counts.push(0);
          this.spun.push(false);
        }
        this.counts[k]!++;
      }
    }
    this.planned = n;
    this.intoDead = 0;
    return n;
  }

  dir(i: number): THREE.Vector3 {
    return this.dirs[i]!;
  }

  /** Pellet `i`'s push, spin and damage, and its chance to burst a body it kills up close. */
  aim(i: number, shot: ShotSpec, def: WeaponDef, gib: boolean): void {
    if (i === 0) this.damage = shot.damage;
    shot.damage = this.damage;
    shot.skipCorpses = undefined;

    if (i >= this.planned) {
      shot.force = def.force * this.bonusPush;
      shot.ragdollTorque = undefined;
      return;
    }
    const d = this.dist[i]!;
    shot.force = flingForce(def.force, d) * this.bonusPush;
    shot.ragdollTorque = undefined;
    shot.gib = gib || (d < TUNING.shotgun.pointBlank && Math.random() < POINT_BLANK_GIB);
    const target = this.targets[i];
    if (!target) return;
    // Killed by an earlier pellet of this pull: past the budget, this one passes his corpse by.
    if (!target.alive && this.intoDead++ >= FRESH_CORPSE_PELLETS) shot.skipCorpses = true;
    const k = this.bodies.indexOf(target);
    if (k < 0) return;
    // The cap goes by the row's own damage, so a perk's multiplier still multiplies what is left. The Pound of Flesh choke
    // lifts it (`pullCap`), but not on a boss.
    shot.damage = this.damage * pelletShare(this.counts[k]!, def.damage, pullCapOf(def.pullCap, target.isBoss));
    // A rubber round knocks a man flat itself (`after`); it never spins him.
    if (def.load === 'rubber' || def.load === 'flash' || this.spun[k]) return;
    if (this.counts[k]! < spinNeeds(def.pellets)) return;
    const torque = flingTorque(d, this.bonusTorque);
    if (torque <= 0) return;
    this.spun[k] = true;
    shot.ragdollTorque = torque;
  }

  /**
   * After pellet `i`'s ray: a rubber round knocks its man flat and concusses him; a flash shell bursts where it stopped; a
   * slug's pressure wave and bowling go off round every body it skewered.
   */
  after(i: number, res: ShotResult, def: WeaponDef, normal?: THREE.Vector3): void {
    const c = this.ctx;
    if (def.slug) {
      // The wave is the host's to throw (a guest's copy cannot knock a man down): the host's watcher throws a guest's.
      if (!c.coop?.world || c.coop.hosting) slugWave(c, c.player.eye, res.end, this.dirs[i] ?? c.player.forward, this.found);
      return;
    }
    if (def.load === 'rubber') {
      const target = i < this.planned ? this.targets[i] : null;
      if (!target || !res.hitEnemy || !target.alive) return;
      const d = this.dirs[i]!;
      const flat = this.flat.set(d.x, 0, d.z);
      if (flat.lengthSq() > 1e-6) flat.normalize();
      const speed = lerp(RUBBER.punt[1], RUBBER.punt[0], flingAt(this.dist[i]!)) * Math.min(this.bonusPush, 1.3);
      c.enemies.knockdown?.(target, flat, speed);
      c.enemies.afflict(target, 'daze', res.headshot ? RUBBER.dazeHead : RUBBER.daze);
      return;
    }
    if (def.load === 'flash') {
      flashBurst(c, res.end, normal);
      const n = c.enemies.query(res.end, FLASH.radius, this.found);
      for (let k = 0; k < n; k++) {
        const e = this.found[k]!;
        // Shuttered visors (an Elite adaptation) take most of it.
        if (e.alive) c.enemies.afflict(e, 'daze', FLASH.daze * ((e as { flashScale?: number }).flashScale ?? 1));
      }
      c.events?.emit('weapon:flash', { position: res.end, radius: FLASH.radius });
    }
  }

}

const _flat = new THREE.Vector3();
const _away = new THREE.Vector3();

/**
 * The slug's wave (`SLUG`) along its path from `from` to `to` (where it stopped), `dir` its direction: the living it passed
 * close to are knocked flat away from its line or stagger, and the one standing in its line just past where it stopped is
 * bowled over down it. No damage. Alone or the host only: a knockdown is the host's (EnemyManager `knockdown`), which every
 * screen then shows; a guest's slug is waved by the host's watcher (weapons/watch.ts).
 */
export function slugWave(c: Ctx, from: THREE.Vector3, to: THREE.Vector3, dir: THREE.Vector3, found: EnemyInstance[]): number {
  _flat.set(dir.x, 0, dir.z);
  if (_flat.lengthSq() < 1e-6) return 0;
  _flat.normalize();
  const mid = _away.addVectors(from, to).multiplyScalar(0.5);
  const n = c.enemies.query(mid, from.distanceTo(to) * 0.5 + SLUG.wave + SLUG.bowl, found);
  let felled = 0;
  for (let j = 0; j < n; j++) {
    const e = found[j]!;
    if (!e.alive || e.isBoss) continue;
    const p = e.position;
    if (inBowlingLane(to.x, to.z, p.x, p.z, dir.x, dir.z)) {
      if (c.enemies.knockdown?.(e, _flat, SLUG.bowlSpeed)) felled++;
      continue;
    }
    const { d, t } = pathDistance(p.x, p.z, from.x, from.z, to.x, to.z);
    // Skewered (or stood where it went in): the round itself dealt with him.
    if (d < SLUG.skewered || t <= 0 || t >= 1) continue;
    if (d <= SLUG.flat) {
      // Away from the line, and a little along it.
      const sx = p.x - (from.x + (to.x - from.x) * t), sz = p.z - (from.z + (to.z - from.z) * t);
      const sl = Math.hypot(sx, sz) || 1;
      const away = _away.set(sx / sl + _flat.x * 0.4, 0, sz / sl + _flat.z * 0.4).normalize();
      if (c.enemies.knockdown?.(e, away, SLUG.bowlSpeed * 0.8)) felled++;
      else c.enemies.afflict(e, 'daze', SLUG.daze);
    } else if (d <= SLUG.wave) c.enemies.afflict(e, 'daze', SLUG.daze);
  }
  return felled;
}
