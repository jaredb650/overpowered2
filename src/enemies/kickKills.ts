/**
 * The bodies a flying kick killed, in flight (owner, 2026-12-06; the gore itself is weapons/melee/kickGore.ts). For
 * `WATCH` seconds after the kill, on **every screen** (the damage model starts it from the kill, which every screen plays):
 *
 * - **A blood trail** off the body while it flies at `TRAIL_SPEED` or more: a strand (`fx.gibTrail`) every `TRAIL_EVERY`
 *   seconds and a drop now and then.
 * - **The wall gibs him.** A ray along the body's flat motion from where it was last frame meets a wall (normal y under
 *   `splat.wallNormalY` either way) with the body going `splat.minSpeed` or more into it: the body bursts there (gore `gib`,
 *   the game's own gib: limbs, trunk pieces, organs), blood sprayed and stamped on the wall, the squelch and the thud.
 *
 * Each screen finds its own wall from its own copy of the body: the throw is the same on every screen (it follows the kick's
 * force), so it meets the same wall. The kicker's flight tracker (weapons/melee/kickFlight.ts) leaves such a body to this
 * and no longer holds it to the wall. Eight slots, nothing allocated while it runs.
 */
import * as THREE from 'three';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { KICK_RULES } from '../weapons/melee/kickData';

const SPLAT = KICK_RULES.splat;
/** Seconds a kick-killed body is watched. */
export const WATCH = 1.6;
/** The trail runs while the body flies at least this fast (m/s), a strand each `TRAIL_EVERY` seconds. */
const TRAIL_SPEED = 4;
const TRAIL_EVERY = 0.06;
/** A strand's size (a trunk piece's is 1). Bigger stacked into a red cloud over a body flying straight away from the eye. */
const TRAIL_SIZE = 0.55;
/** How far past its step the wall ray reaches from the hips (kickFlight.ts `SPLAT_REACH`: a body goes head first). */
const REACH = 1.05;
const VEL_SMOOTH = 0.45;
/** Force of the gib (the blast force gore sizes the burst by). */
export const SPLAT_GIB_FORCE = 900;
const SLOTS = 8;

/** Bodies marked to gib on the wall they meet: read by the kicker's flight tracker so it does not hold them there. */
const marked = new WeakSet<CharacterInstance>();
/** True while this body is watched to gib on a wall (a flying kick killed it). */
export const gibsOnWall = (char: CharacterInstance | null | undefined): boolean => !!char && marked.has(char);

interface Watch {
  char: CharacterInstance | null;
  left: number;
  age: number;
  trail: number;
  hasPrev: boolean;
  hasVel: boolean;
  readonly prev: THREE.Vector3;
  readonly vel: THREE.Vector3;
}

/** What it did, for the tests and the probes. Counts only go up. */
export interface KickKillStats {
  watched: number;
  trails: number;
  gibs: number;
}

export class KickKills {
  readonly stats: KickKillStats = { watched: 0, trails: 0, gibs: 0 };
  private readonly slots: Watch[] = Array.from({ length: SLOTS }, () => ({
    char: null, left: 0, age: 0, trail: 0, hasPrev: false, hasVel: false, prev: new THREE.Vector3(), vel: new THREE.Vector3(),
  }));
  private readonly here = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private readonly into = new THREE.Vector3();
  private readonly ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly info: DamageInfo = {
    amount: 100, type: 'crush', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: SPLAT_GIB_FORCE, source: 'wallSplat',
    bone: 2, region: 'chest',
  };

  constructor(private readonly ctx: Pick<Ctx, 'gore' | 'physics' | 'fx' | 'audio'> & Partial<Pick<Ctx, 'render'>>) {}

  /** A body a flying kick just killed (gore has it): watched for its trail and its wall. */
  watch(char: CharacterInstance): void {
    let slot: Watch | null = null;
    let oldest = this.slots[0]!;
    for (const w of this.slots) {
      if (w.char === char) { slot = w; break; }
      if (!w.char && !slot) slot = w;
      if (w.left < oldest.left) oldest = w;
    }
    slot ??= oldest;
    if (slot.char && slot.char !== char) marked.delete(slot.char);
    slot.char = char;
    slot.left = WATCH;
    slot.age = 0;
    slot.trail = 0;
    slot.hasPrev = false;
    slot.hasVel = false;
    marked.add(char);
    this.stats.watched++;
  }

  /** Whether this body is watched now. */
  watches(char: CharacterInstance): boolean {
    for (const w of this.slots) if (w.char === char) return true;
    return false;
  }

  clear(): void {
    for (const w of this.slots) this.end(w);
  }

  /** One frame of world time. */
  tick(dt: number): void {
    if (dt <= 0) return;
    for (const w of this.slots) {
      if (!w.char) continue;
      w.left -= dt;
      w.age += dt;
      const here = this.ctx.gore.centerOf?.(w.char, this.here) ? this.here : null;
      if (!here || w.left <= 0) {
        this.end(w);
        continue;
      }
      if (!w.hasPrev) {
        w.prev.copy(here);
        w.hasPrev = true;
        continue;
      }
      const step = this.step.subVectors(here, w.prev);
      const length = step.length();
      step.divideScalar(dt);
      if (w.hasVel) w.vel.lerp(step, VEL_SMOOTH);
      else w.vel.copy(step);
      w.hasVel = true;
      const speed = w.vel.length();
      if (this.wall(w, here, Math.max(length, speed * dt))) continue;
      w.prev.copy(here);
      if (speed >= TRAIL_SPEED) {
        w.trail -= dt;
        if (w.trail <= 0) {
          w.trail = TRAIL_EVERY;
          this.ctx.fx.gibTrail?.(here, w.vel, TRAIL_SIZE);
          if (this.stats.trails++ % 2 === 0) this.ctx.fx.bloodDrip?.(here, w.vel, 1.2);
        }
      } else if (w.age > 0.35) {
        // Landed: nothing more to watch.
        this.end(w);
      }
    }
  }

  private end(w: Watch): void {
    if (w.char) marked.delete(w.char);
    w.char = null;
  }

  /** The wall test, along the flat part of the motion from last frame's spot. True when it gibbed him. */
  private wall(w: Watch, here: THREE.Vector3, step: number): boolean {
    const physics = this.ctx.physics;
    if (!physics?.raycastInto || !DevFlags.gibbing) return false;
    const flat = Math.hypot(w.vel.x, w.vel.z);
    if (flat < SPLAT.minSpeed) return false;
    const dir = this.into.set(w.vel.x / flat, 0, w.vel.z / flat);
    const ray = this.ray;
    if (!physics.raycastInto(w.prev, dir, step + REACH, CG.World, ray)) return false;
    if (Math.abs(ray.normal.y) >= SPLAT.wallNormalY) return false;
    if (-(dir.x * ray.normal.x + dir.z * ray.normal.z) * flat < SPLAT.minSpeed) return false;
    const char = w.char!;
    this.end(w);
    this.burst(char, here, ray, dir);
    return true;
  }

  /** Bursts him on the wall: the game's gib, and the wall painted. */
  private burst(char: CharacterInstance, at: THREE.Vector3, ray: RayHit, dir: THREE.Vector3): void {
    const { ctx } = this;
    const info = this.info;
    info.point.copy(at);
    info.dir.copy(dir);
    ctx.gore.gib(char, at, SPLAT_GIB_FORCE, info);
    this.stats.gibs++;
    const wall = ray.point;
    ctx.fx.bloodHit(wall, dir, 2.2);
    ctx.fx.bloodSpray?.(wall, ray.normal, 1, true);
    ctx.fx.bloodPuff?.(wall, ray.normal, 1, 1.6, 'gib');
    const decals = ctx.render?.decals;
    if (decals) {
      decals.add('blood', wall, ray.normal, 1.8, Math.random() * Math.PI * 2);
      decals.add('blood', this.step.copy(wall).addScaledVector(ray.normal, 0.01).setY(wall.y - 0.5), ray.normal, 1.2, Math.random() * Math.PI * 2);
    }
    ctx.audio.play('gib_squelch', { position: wall, pitchJitter: 0.1 });
    ctx.audio.play('stomp_impact', { position: wall, pitch: 0.75, pitchJitter: 0.04 });
  }
}
