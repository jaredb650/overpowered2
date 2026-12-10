/**
 * Bodies a kick threw, watched in flight (kicks-and-parkour plan, docs/proposals/kick-parkour.md, 3.11 and 3.12). `Kick`
 * owns one and hands it every body a kick sends flying: a man it hit (`watch`, alive or killed by it) and every dead body
 * its boot punted (`watchCorpse`, from `GoreSystem.punt`'s `out`). Each frame, for `bowl.watch` seconds a body:
 *
 * - **Body bowling.** While the body moves at `bowl.minSpeed` or more it knocks down the living it passes within
 *   `bowl.radius` (and `bowl.height` of its height), once each, `bowl.maxStruck` a throw: a `bodyBowl` hit, which the damage
 *   model turns into a real knockdown (enemies/damage.ts). Bosses and machines take the damage and stay up.
 * - **Wall splat.** A ray from where the body was last frame along its motion meets a wall (normal y under
 *   `splat.wallNormalY` either way) with the body going `splat.minSpeed` or more into it, within `splat.maxFlown` metres of
 *   the kick: once a throw. A living man takes a `wallSplat` hit, and the damage model holds him to the wall on every
 *   screen (enemies/wallHold.ts). A dead body is held here, on this screen alone. Blood on the wall, the thud, a shake.
 *
 * The Bellows' `watchFlight` / `tickFlying` (weapons/bellows.ts) is the pattern; the Bellows itself is not touched. It runs on
 * the kicker's screen only: a co-op guest's bowl and splat are claims like any other hit, and the host's answer reaches every
 * screen. Eight slots, nothing allocated while it runs.
 */
import * as THREE from 'three';
import { confirmKickKill } from './kickKill';
import { CG, type CharacterInstance, type CorpseHit, type Ctx, type DamageInfo, type GoreSystem, type RayHit } from '../../core/contracts';
import { toldKill, type EnemyInstance, type KickMove } from '../../core/gameplay';
import { FLYING_KNEE, KICK_RULES } from './kickData';
import { bossHit } from '../data';
import { bodyTypeOf } from '../../enemies/outpost/elite/plan';
import { WALL_FLOAT, WALL_LIFT_GAIN, WALL_LIFT_MAX, WALL_LIFT_MIN } from '../../enemies/wallHold';
import { splatsOnWall } from '../../enemies/kickKills';
import { SPLAT_FORCE_PER_SPEED } from './kickGore';

const BOWL = KICK_RULES.bowl;
const SPLAT = KICK_RULES.splat;
const JUGGLE = KICK_RULES.juggle;

/** Hips over the floor of a man standing, metres (plan 3.13: "about 1.0 m over `groundY`"). */
export const STANDING_HIPS = 1.0;

/** Moves that do not throw flat, and so never splat a body on a wall (plan 3.12). The flying knee blasts flat: it splats. */
const NO_SPLAT: ReadonlySet<KickMove> = new Set<KickMove>(['groundKnee', 'legSweepL', 'legSweepR', 'hopOver', 'stomp']);

const _hips = new THREE.Vector3();
/**
 * How far past its step the wall ray reaches from the hips. The plan's `splat.rayPad` (0.55) is from the hips, but a man thrown
 * backward goes head and shoulders first: on the range his upper body met the wall with his hips 0.7 to 0.9 m off it, and at
 * 0.55 no Sparta kick ever splatted (0.95 splatted one real Sparta kick in three). The speed into the wall still has to be
 * `splat.minSpeed`.
 */
const SPLAT_REACH = Math.max(SPLAT.rayPad, 1.05);
/** Share of a frame's own velocity taken into the smoothed one (about three frames' worth). */
const VEL_SMOOTH = 0.45;
/** The held bone is the chest, this far over the hips `centerOf` gives. */
const CHEST_OVER_HIPS = 0.3;

/**
 * "In the air" (plan 3.13), the one test `Kick` and the damage model share: alive (the caller's to know), held by gore, not
 * landed, and his hips `juggle.airborneRise` or more over where they are when he stands. False for anything gore does not
 * have down.
 */
export function inTheAir(gore: Pick<GoreSystem, 'downed' | 'centerOf'>, char: CharacterInstance): boolean {
  const down = gore.downed(char);
  if (!down || down.landed === true || down.standing) return false;
  if (!gore.centerOf?.(char, _hips)) return false;
  const floor = down.groundY ?? _hips.y - STANDING_HIPS;
  return _hips.y - floor >= STANDING_HIPS + JUGGLE.airborneRise;
}

/** A bowl hit's damage and force by the body's speed (plan 3.11). */
export const bowlDamage = (speed: number): number => Math.min(BOWL.damageMax, BOWL.damageBase + BOWL.damagePer * (speed - BOWL.minSpeed));
export const bowlForce = (speed: number): number => Math.min(BOWL.forceMax, BOWL.forceBase + BOWL.forcePer * (speed - BOWL.minSpeed));
/** A splat's damage by the body's speed into the wall (plan 3.12). */
export const splatDamage = (speed: number): number =>
  Math.min(SPLAT.damageMax, SPLAT.damageBase + SPLAT.damagePer * Math.max(0, speed - SPLAT.minSpeed));

/**
 * Speed-scaled first-hard-impact damage for a flying-knee launch (wall, ground, prop, or vehicle):
 * scales cleanly with impact speed up to `FLYING_KNEE.impactDamageMax` so knee + first impact kills ~90% of Endless Humans R1–10.
 * For non-boss Brutes (`id === 'brute'`), scales relative to `maxHealth` (`FLYING_KNEE.bruteImpactShare`) so a full-health Brute
 * survives knee + impact at ~5–15% HP across every round (1–10), while an already-damaged Brute (<~85% HP) dies on impact.
 * Bosses still pass through `bossHit()`.
 */
export const kneeImpactDamage = (
  speed: number,
  enemy?: Pick<EnemyInstance, 'id' | 'isBoss' | 'maxHealth'>,
): number => {
  if (enemy && !enemy.isBoss && bodyTypeOf(enemy.id) === 'brute' && enemy.maxHealth > 0) {
    const frac = Math.min(
      1,
      Math.max(0, (speed - SPLAT.minSpeed) / Math.max(1, FLYING_KNEE.bruteImpactFullSpeed - SPLAT.minSpeed)),
    );
    return enemy.maxHealth * FLYING_KNEE.bruteImpactShare * frac;
  }
  return Math.min(
    FLYING_KNEE.impactDamageMax,
    Math.max(
      splatDamage(speed),
      SPLAT.damageBase + FLYING_KNEE.impactDamagePer * Math.max(0, speed - SPLAT.minSpeed),
    ),
  );
};

interface Flight {
  active: boolean;
  /** The body: a character gore has (dead, or down and alive), or a corpse hit. */
  char: CharacterInstance | null;
  readonly corpse: CorpseHit;
  /** The man it was, so it does not knock itself down, and whether he was alive when it was thrown. */
  self: EnemyInstance | null;
  uid: number;
  splats: boolean;
  knee: boolean;
  splatted: boolean;
  left: number;
  age: number;
  flown: number;
  hasPrev: boolean;
  readonly prev: THREE.Vector3;
  hasVel: boolean;
  readonly vel: THREE.Vector3;
  readonly struck: Int32Array;
  count: number;
  /** A dead body held to a wall: seconds left, and the point its chest is held at. */
  hold: number;
  lift: number;
  readonly holdAt: THREE.Vector3;
}

const blankHit = (): CorpseHit => ({ distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3(), handle: null, bone: -1, region: 'chest' });

/** What a frame of the tracker did, for the tests and the probes. Counts only go up; `clear` zeroes them. */
export interface KickFlightStats {
  watched: number;
  bowled: number;
  splats: number;
  corpseSplats: number;
}

export class KickFlight {
  readonly stats: KickFlightStats = { watched: 0, bowled: 0, splats: 0, corpseSplats: 0 };
  private readonly slots: Flight[] = [];
  private readonly list: EnemyInstance[] = [];
  private readonly here = new THREE.Vector3();
  private readonly way = new THREE.Vector3();
  private readonly into = new THREE.Vector3();
  private readonly ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
  private readonly info: DamageInfo = {
    amount: 0, type: 'crush', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 0, source: 'bodyBowl', bone: 2, region: 'chest',
  };
  /** The dead body being held this call, and the step it is held over: read by the one pull function. */
  private holding: Flight | null = null;
  private stepDt = 1 / 60;
  private readonly pull = (position: THREE.Vector3, velocity: THREE.Vector3): void => this.spring(position, velocity);

  constructor(private readonly ctx: Ctx) {
    for (let i = 0; i < BOWL.slots; i++) {
      this.slots.push({
        active: false, char: null, corpse: blankHit(), self: null, uid: 0, splats: true, knee: false, splatted: false, left: 0, age: 0, flown: 0,
        hasPrev: false, prev: new THREE.Vector3(), hasVel: false, vel: new THREE.Vector3(), struck: new Int32Array(BOWL.maxStruck), count: 0, hold: 0, lift: 0, holdAt: new THREE.Vector3(),
      });
    }
  }

  /** Whether a flight is following this body now: a man thrown (`char`) or a dead body punted (`handle`). */
  watches(char: CharacterInstance | null, handle: unknown): boolean {
    for (const f of this.slots) {
      if (!f.active) continue;
      if ((char && f.char === char) || (handle && f.corpse.handle === handle)) return true;
    }
    return false;
  }

  /** Bodies being watched now. */
  get active(): number {
    let n = 0;
    for (const f of this.slots) if (f.active) n++;
    return n;
  }

  /**
   * A man this kick threw: alive and down, or just killed by it. `move` is the kick (no splat for the knees, the sweep and
   * the hop). A body already watched starts a new flight in its own slot.
   */
  watch(enemy: EnemyInstance, move: KickMove): void {
    const f = this.slotFor(enemy.char, null);
    f.char = enemy.char;
    f.corpse.handle = null;
    f.self = enemy;
    f.uid = enemy.uid;
    this.begin(f, move);
  }

  /** A dead body this kick's boot punted (`GoreSystem.punt`'s `out`). */
  watchCorpse(hit: CorpseHit, move: KickMove): void {
    if (!hit.handle) return;
    const f = this.slotFor(null, hit.handle);
    f.char = null;
    f.corpse.distance = hit.distance;
    f.corpse.point.copy(hit.point);
    f.corpse.normal.copy(hit.normal);
    f.corpse.handle = hit.handle;
    f.corpse.bone = hit.bone;
    f.corpse.region = hit.region;
    f.self = null;
    f.uid = 0;
    this.begin(f, move);
  }

  clear(): void {
    for (const f of this.slots) this.end(f);
    this.stats.watched = this.stats.bowled = this.stats.splats = this.stats.corpseSplats = 0;
  }

  /** One frame of world time. */
  tick(dt: number): void {
    if (dt <= 0) return;
    for (const f of this.slots) {
      if (!f.active) continue;
      f.left -= dt;
      f.age += dt;
      // The man went back to his pool, or got up: nothing of this throw is left to watch.
      if (f.self && f.self.uid !== f.uid) {
        this.end(f);
        continue;
      }
      const here = this.centerOf(f);
      if (!here || (f.left <= 0 && f.hold <= 0)) {
        this.end(f);
        continue;
      }
      if (f.hold > 0) {
        this.holdDead(f, dt);
        continue;
      }
      if (!f.hasPrev) {
        f.prev.copy(here);
        f.hasPrev = true;
        continue;
      }
      const way = this.way.subVectors(here, f.prev);
      const step = way.length();
      if (!f.hasVel && step <= 1e-4) {
        f.prev.copy(here);
        continue;
      }
      // The body's velocity, smoothed over a few frames: physics takes one, two or no sub-steps in a frame, and a frame's
      // own step alone reads 13, 6, 6, 12 m/s for a body flying at 8.
      way.divideScalar(dt);
      if (f.hasVel) f.vel.lerp(way, VEL_SMOOTH);
      else f.vel.copy(way);
      f.hasVel = true;
      const speed = f.vel.length();
      // Metres flown before this step: a body that had flown `maxFlown` already is past splatting.
      const flown = f.flown;
      f.flown += step;
      const maxFlown = f.knee ? FLYING_KNEE.splatMaxFlown : SPLAT.maxFlown;
      if (f.splats && !f.splatted && flown <= maxFlown && speed > 1e-3 && this.splat(f, Math.max(step, speed * dt), speed)) {
        f.prev.copy(here);
        continue;
      }
      f.prev.copy(here);
      if (speed < BOWL.minSpeed) {
        // Landed, or never really flew: done once it has had a moment to get going.
        if (f.age > 0.2) this.end(f);
        continue;
      }
      if (f.count < BOWL.maxStruck) this.bowl(f, here, this.into.copy(f.vel).divideScalar(speed), speed);
    }
  }

  // -------------------------------------------------------------------------------------------

  private begin(f: Flight, move: KickMove): void {
    f.active = true;
    f.splats = !NO_SPLAT.has(move);
    f.knee = move === 'flyingKnee';
    f.splatted = false;
    f.left = f.knee ? FLYING_KNEE.impactWatch : BOWL.watch;
    f.age = 0;
    f.flown = 0;
    f.hasPrev = false;
    f.hasVel = false;
    f.count = 0;
    f.hold = 0;
    const here = this.centerOf(f);
    if (here) {
      f.prev.copy(here);
      f.hasPrev = true;
    }
    this.stats.watched++;
  }

  private end(f: Flight): void {
    f.active = false;
    f.char = null;
    f.self = null;
    f.corpse.handle = null;
    f.hold = 0;
  }

  /** The slot already watching this body, else a free one, else the one with the least time left. */
  private slotFor(char: CharacterInstance | null, handle: unknown): Flight {
    let free: Flight | null = null;
    let oldest = this.slots[0]!;
    for (const f of this.slots) {
      if (f.active && ((char && f.char === char) || (handle && f.corpse.handle === handle))) return f;
      if (!f.active && !free) free = f;
      if (f.left < oldest.left) oldest = f;
    }
    return free ?? oldest;
  }

  private centerOf(f: Flight): THREE.Vector3 | null {
    const gore = this.ctx.gore;
    if (f.char) return gore.centerOf?.(f.char, this.here) ? this.here : null;
    if (f.corpse.handle) return gore.centerOf?.(f.corpse, this.here) ? this.here : null;
    return null;
  }

  /** Every living man the body reaches this frame, once each (plan 3.11). */
  private bowl(f: Flight, at: THREE.Vector3, dir: THREE.Vector3, speed: number): void {
    const { ctx } = this;
    const enemies = ctx.enemies;
    if (!enemies) return;
    const n = enemies.query(at, BOWL.radius + 1, this.list);
    for (let i = 0; i < n && f.count < BOWL.maxStruck; i++) {
      const e = this.list[i]!;
      if (!e.alive || e === f.self) continue;
      const dx = e.center.x - at.x;
      const dz = e.center.z - at.z;
      if (dx * dx + dz * dz > BOWL.radius * BOWL.radius || Math.abs(e.center.y - at.y) > BOWL.height) continue;
      let seen = false;
      for (let k = 0; k < f.count; k++) if (f.struck[k] === e.uid) seen = true;
      if (seen) continue;
      f.struck[f.count++] = e.uid;
      const info = this.info;
      info.source = 'bodyBowl';
      info.type = 'crush';
      info.amount = bowlDamage(speed);
      info.force = bowlForce(speed);
      info.point.copy(e.center);
      info.dir.copy(dir);
      info.dir.y = Math.max(info.dir.y, 0) + BOWL.up;
      info.dir.normalize();
      info.bone = 2;
      info.region = 'chest';
      info.pierces = undefined;
      const result = enemies.applyDamage(e, info);
      this.stats.bowled++;
      const killed = result !== undefined && result !== null && toldKill(result);
      // The kicker's: a body their kick threw killed him (kickKill.ts), heard and marked red as the kick's own kill.
      if (killed) confirmKickKill(ctx);
      ctx.hud?.hitMarker?.(killed ? 'kill' : 'body');
    }
  }

  /**
   * The wall test of plan 3.12, along the body's motion from where it was last frame. For a flying-knee launch (`f.knee`),
   * catches the FIRST hard contact with any solid surface in `CG.World` (walls, ground/floor, props, or vehicles) and deals
   * speed-scaled `kneeImpactDamage` through the standard `wallSplat` hit/kill path (replicated to co-op guests).
   */
  private splat(f: Flight, step: number, speed: number): boolean {
    const { ctx } = this;
    const physics = ctx.physics;
    if (!physics?.raycastInto) return false;
    const ray = this.ray;
    let impactSpeed = 0;
    let isWall = true;
    let dir: THREE.Vector3;

    if (f.knee) {
      if (speed < SPLAT.minSpeed) return false;
      dir = this.into.copy(f.vel).divideScalar(speed);
      let hit = false;
      if (physics.raycastInto(f.prev, dir, step + SPLAT_REACH, CG.World, ray)) {
        if (Math.abs(ray.normal.y) < SPLAT.wallNormalY) {
          const into = -(dir.x * ray.normal.x + dir.y * ray.normal.y + dir.z * ray.normal.z) * speed;
          if (into >= SPLAT.minSpeed) {
            impactSpeed = Math.max(into, speed * 0.85);
            isWall = true;
            hit = true;
          }
        } else if (f.flown >= 0.6 && f.vel.y < -0.5) {
          impactSpeed = speed;
          isWall = false;
          hit = true;
        }
      }
      // Shallow grazing slam into the ground/hood: hips dropped within 0.6 m of a floor after flying >= 1.5 m.
      if (!hit && f.flown >= 1.5 && f.vel.y <= 0.5) {
        const down = this.way.set(0, -1, 0);
        if (physics.raycastInto(this.here, down, 0.6, CG.World, ray) && ray.normal.y >= SPLAT.wallNormalY) {
          impactSpeed = speed;
          isWall = false;
          hit = true;
        }
      }
      if (!hit) return false;
    } else {
      // Along the flat part of the motion: a wall is upright, and a body dropping as it flies would otherwise find the floor
      // first (on the range a standing Sparta kick splatted one throw in three, the same throw each time).
      const flat = Math.hypot(f.vel.x, f.vel.z);
      // Its speed into any wall is at most its flat speed: too slow for a splat, no ray is cast (most of a throw's frames).
      if (flat < SPLAT.minSpeed || flat < 1e-3) return false;
      dir = this.into.set(f.vel.x / flat, 0, f.vel.z / flat);
      if (!physics.raycastInto(f.prev, dir, step + SPLAT_REACH, CG.World, ray)) return false;
      if (Math.abs(ray.normal.y) >= SPLAT.wallNormalY) return false;
      // Speed into the wall: the flat part of the body's motion along the wall's inward normal.
      const into = -(dir.x * ray.normal.x + dir.z * ray.normal.z) * flat;
      if (into < SPLAT.minSpeed) return false;
      impactSpeed = into;
      isWall = true;
    }

    // Breakable windows/glass: shatter cleanly and let the kicked ragdoll fly straight through instead of bouncing/splatting.
    const objects = ctx.world?.objects;
    if (objects?.isBreakableGlass?.(ray.collider)) {
      objects.shatterGlass?.(ray.collider, ray.point, 'ragdoll_glass', 0.75);
      return false;
    }

    f.splatted = true;
    if (f.char) ctx.fx?.kneeTrailStop?.(f.char);
    const e = f.self;
    let paintBlood = true;
    if (e && e.alive) {
      // The living: a hit, and the damage model holds him to the wall on every screen from it (or splats him if lethal).
      // `force` carries the impact speed (tenths of m/s) so every screen scales the splatter and extra damage alike.
      const info = this.info;
      info.source = 'wallSplat';
      info.type = 'crush';
      const rawDamage = f.knee ? kneeImpactDamage(impactSpeed, e) : splatDamage(impactSpeed);
      info.amount = bossHit(e.isBoss, rawDamage);
      info.force = Math.max(1, Math.round(impactSpeed * SPLAT_FORCE_PER_SPEED));
      info.point.copy(isWall ? f.prev : ray.point);
      info.dir.copy(ray.normal).negate();
      info.bone = 2;
      info.region = 'chest';
      info.pierces = f.knee && !e.isBoss ? true : undefined;
      const result = ctx.enemies?.applyDamage(e, info);
      const killed = result !== undefined && result !== null && toldKill(result);
      // The kicker's: a body their kick threw killed him (kickKill.ts), heard and marked red as the kick's own kill.
      if (killed) {
        confirmKickKill(ctx);
        paintBlood = false;
      }
      ctx.hud?.hitMarker?.(killed ? 'kill' : 'body');
      this.stats.splats++;
    } else if (splatsOnWall(f.char)) {
      // A flying kick's kill: KickKills paints the big wall/ground splatter and deals speed-scaled extra damage (never a full gib). Not held.
      this.stats.corpseSplats++;
      paintBlood = !isWall;
    } else {
      // The dead: held to upright walls here, on this screen alone (never pinned to flat floors).
      if (isWall) {
        f.hold = SPLAT.hold;
        f.lift = 0;
        f.holdAt.copy(ray.point).addScaledVector(ray.normal, SPLAT.standoff);
        f.holdAt.y = f.prev.y + CHEST_OVER_HIPS;
      }
      this.stats.corpseSplats++;
    }
    this.shown(ray, dir, paintBlood, isWall);
    return true;
  }

  /** Blood on the surface, the thud, a shake and the callout. */
  private shown(ray: RayHit, dir: THREE.Vector3, paintBlood = true, isWall = true): void {
    const { ctx } = this;
    const at = ray.point;
    if (paintBlood) {
      ctx.fx?.bloodHit?.(at, dir, 1.6);
      ctx.render?.decals?.add('blood', at, ray.normal, 1.1, Math.random() * Math.PI * 2);
      ctx.audio?.play('stomp_impact', { position: at, pitch: 0.8, pitchJitter: 0.04 });
    }
    ctx.fx?.impact?.(at, ray.normal, ray.surface, 1.2);
    ctx.audio?.play('kick_impact', { position: at, pitchJitter: 0.05 });
    const eye = ctx.player?.eye;
    if (eye) {
      const d = eye.distanceTo(at);
      if (d < SPLAT.shakeRange) ctx.camera?.addTrauma(SPLAT.shake * (1 - d / SPLAT.shakeRange));
    }
    ctx.hud?.callout?.(isWall ? 'WALL SPLAT' : 'GROUND SLAM');
  }

  /** A dead body held to the wall for its second, then let go to slide down. */
  private holdDead(f: Flight, dt: number): void {
    f.hold -= dt;
    if (f.hold <= 0) {
      this.end(f);
      return;
    }
    const gore = this.ctx.gore;
    this.holding = f;
    this.stepDt = dt;
    const target = f.char ?? f.corpse;
    const at = gore.carry?.(target, this.pull, SPLAT.share, WALL_FLOAT) ?? null;
    this.holding = null;
    if (!at) this.end(f);
  }

  /** The spring on the held chest: toward the point off the wall, damped, with the lift (enemies/wallHold.ts, the same hold). */
  private spring(position: THREE.Vector3, velocity: THREE.Vector3): void {
    const f = this.holding;
    if (!f) return;
    const dt = this.stepDt;
    const k = SPLAT.spring;
    const c = SPLAT.damping;
    const dy = f.holdAt.y - position.y;
    f.lift = Math.min(WALL_LIFT_MAX, Math.max(WALL_LIFT_MIN, f.lift + dy * WALL_LIFT_GAIN * dt));
    velocity.x += ((f.holdAt.x - position.x) * k - velocity.x * c) * dt;
    velocity.y += (dy * k - velocity.y * c + f.lift) * dt;
    velocity.z += ((f.holdAt.z - position.z) * k - velocity.z * c) * dt;
  }
}
