/**
 * The bodies a flying kick killed, in flight (owner, 2026-12-06; the gore itself is weapons/melee/kickGore.ts). For
 * `WATCH` seconds after the kill:
 *
 * - **A blood trail** off the body while it flies at `TRAIL_SPEED` or more: a strand (`fx.gibTrail`) every `TRAIL_EVERY`
 *   seconds and a drop now and then (runs on every screen).
 * - **Big wall splatter + speed-scaled extra damage (never a full gib).** When the body strikes a wall at `splat.minSpeed`
 *   or more into it:
 *   - leaves a large speed-scaled blood splatter on the wall (`wallSplatterSize`: ~1.0 m at 10 m/s to ~2.5 m at 40+ m/s)
 *     using the game's existing big wall blood decal/run path, plus a short blood spray burst off the wall;
 *   - deals extra damage scaled by impact speed using only what the body still has (`rollSplatGore`), reusing the existing
 *     `gore.headshot(..., 'burst')` and `gore.sever(...)` + `gore.holdPart(...)` calls so severed limbs bounce back off the
 *     wall rather than passing through it.
 *
 * Co-op: the host is authoritative. The host detects the wall impact, rolls the splat outcome, applies it locally, and emits
 * `kick:splat` (sent to guests as `ksplat` in net/world/hits.ts). Guests do not decide wall splats locally; they apply the
 * host's exact outcome via `applyRemote`. Eight active watch slots, zero hot-path allocations.
 */
import * as THREE from 'three';
import type { GoreRegion } from '../characters/rig';
import { isGuest } from '../core/coop';
import { CG, type CharacterInstance, type Ctx, type DamageInfo, type GoreSystem, type RayHit } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { rigInfo } from '../gore/rigInfo';
import { KICK_RULES } from '../weapons/melee/kickData';
import {
  KICK_GORE_LIMBS, kickGoreRoll, limbsOf, packSplatGore, rollSplatGore, wallSplatterSize,
  type KickSplatGore, type SplatBodyState,
} from '../weapons/melee/kickGore';

const SPLAT = KICK_RULES.splat;
/** Seconds a kick-killed body is watched in flight. */
export const WATCH = 1.6;
/** The trail runs while the body flies at least this fast (m/s), a strand each `TRAIL_EVERY` seconds. */
const TRAIL_SPEED = 4;
const TRAIL_EVERY = 0.06;
/** A strand's size (a trunk piece's is 1). Bigger stacked into a red cloud over a body flying straight away from the eye. */
const TRAIL_SIZE = 0.55;
/** How far past its step the wall ray reaches from the hips (kickFlight.ts `SPLAT_REACH`: a body goes head first). */
const REACH = 1.05;
const VEL_SMOOTH = 0.45;
const SLOTS = 8;
/** Recent kick-killed corpses remembered by uid so a late host `ksplat` message still finds its copy on a guest. */
const RECENT = 16;

type KickKillsCtx = Pick<Ctx, 'gore' | 'physics' | 'fx' | 'audio'> & Partial<Pick<Ctx, 'render' | 'events' | 'coop' | 'world'>>;

const epochOf = (char: CharacterInstance): number => (char as { epoch?: number }).epoch ?? 0;

/** Currently watched corpses (flying-kick kills). */
const watched = new WeakSet<CharacterInstance>();
/** Corpses that already splatted on a wall (stores `epoch` so recycled characters are automatically clean). */
const splatted = new WeakMap<CharacterInstance, number>();

/** True while this body is handled by `KickKills` (watched or already splatted on a wall), so `KickFlight` will not pin it. */
export const splatsOnWall = (char: CharacterInstance | null | undefined): boolean =>
  !!char && (watched.has(char) || splatted.get(char) === epochOf(char));

/** Back-compat alias for `splatsOnWall` (no longer gibs). */
export const gibsOnWall = splatsOnWall;

const _bonePos = new THREE.Vector3();
const _intoDir = new THREE.Vector3();
const _wallOff = new THREE.Vector3();
const _sheetAt = new THREE.Vector3();
const _runAt = new THREE.Vector3();
const _tangent = new THREE.Vector3();
const _bounce = new THREE.Vector3();
const _splatLimbs: GoreRegion[] = [];
const _splatHit: DamageInfo = {
  amount: 100, type: 'crush', point: new THREE.Vector3(), dir: new THREE.Vector3(), force: 120, source: 'wallSplat',
  bone: 2, region: 'chest',
};

/**
 * Inspects what head/limbs `char` still has and picks the remaining limb closest to the wall plane (the side that struck).
 */
export function readSplatBodyState(
  char: CharacterInstance,
  gore: Pick<GoreSystem, 'headGoing'>,
  wallPoint: THREE.Vector3,
  wallNormal: THREE.Vector3,
  canSplit: boolean,
  limbHp?: ReadonlyMap<GoreRegion, number>,
): SplatBodyState {
  const hasHead = !char.severed.has('head') && !gore.headGoing?.(char);
  let limbs = 0;
  let preferredLimb = -1;
  let minDist = Infinity;
  let maxDist = -Infinity;
  const rig = char.rig;
  const info = rig?.bones?.length ? rigInfo(rig) : null;
  if (char.root?.updateMatrixWorld) char.root.updateMatrixWorld(true);

  for (let i = 0; i < KICK_GORE_LIMBS.length; i++) {
    const region = KICK_GORE_LIMBS[i]!;
    if (char.severed.has(region)) continue;
    if (limbHp && !limbHp.has(region)) continue;
    limbs |= 1 << i;
    const boneIdx = info?.severBone.get(region);
    const bone = boneIdx !== undefined ? char.bones?.[boneIdx] : undefined;
    if (bone?.matrixWorld) {
      _bonePos.setFromMatrixPosition(bone.matrixWorld);
      const d = (_bonePos.x - wallPoint.x) * wallNormal.x
        + (_bonePos.y - wallPoint.y) * wallNormal.y
        + (_bonePos.z - wallPoint.z) * wallNormal.z;
      if (d < minDist) {
        minDist = d;
        preferredLimb = i;
      }
      if (d > maxDist) maxDist = d;
    }
  }
  // If all measured limbs are essentially equidistant (e.g. flat back impact or unposed stub), break ties via RNG.
  if (maxDist - minDist < 0.05) preferredLimb = -1;
  return { hasHead, limbs, preferredLimb, canSplit: canSplit && !char.severed.has('abdomen') };
}

/**
 * Paints the big speed-scaled blood splatter on the wall (`wallSplatterSize`: 1.0 m at 10 m/s -> 2.5 m at 40+ m/s)
 * via the existing big wall decal/run path, plus a short blood spray burst off the wall and wet wall-thud audio.
 * Returns the splatter size in metres.
 */
export function paintWallSplatter(
  ctx: KickKillsCtx,
  wall: THREE.Vector3,
  normal: THREE.Vector3,
  speed: number,
): number {
  const size = wallSplatterSize(speed);
  const t = Math.min(1, Math.max(0, (speed - 10) / 30));
  _intoDir.copy(normal).negate();
  _wallOff.copy(wall).addScaledVector(normal, 0.08);
  // Horizontal tangent along the wall for spacing vertical runs.
  const tl = Math.hypot(normal.z, normal.x);
  if (tl > 1e-4) _tangent.set(-normal.z / tl, 0, normal.x / tl);
  else _tangent.set(1, 0, 0);

  const isWall = Math.abs(normal.y) < SPLAT.wallNormalY;
  const decals = ctx.render?.decals;
  if (decals) {
    if (typeof decals.big === 'function') {
      if (isWall) {
        // Main vertical wall sheet (its dense impact core sits slightly above center, so shift down so core hits `wall`).
        _sheetAt.copy(wall);
        _sheetAt.y -= size * 0.14;
        decals.big('sheet', _sheetAt, normal, size, _intoDir);
        // Heavy radial burst right on the impact center for strong dark-red coverage.
        decals.big('burst', wall, normal, size * 0.72, _intoDir);
        // Animated gravity runs down the wall from the splatter core.
        if (typeof decals.run === 'function') {
          const runs = speed >= 28 ? 3 : 2;
          for (let i = 0; i < runs; i++) {
            const frac = (i / (runs - 1) - 0.5) * 2;
            _runAt.copy(wall).addScaledVector(_tangent, frac * size * 0.22);
            _runAt.y += (i === 1 ? 0.06 : -0.05) * size;
            decals.run(_runAt, normal, size * (i === 1 ? 0.36 : 0.28));
          }
        }
      } else {
        // Ground / horizontal surface slam: big radial blood burst without vertical wall runs.
        decals.big('burst', wall, normal, size * 0.85, _intoDir);
      }
    } else {
      decals.add('blood', wall, normal, size, Math.random() * Math.PI * 2);
    }
  }

  // Short blood spray burst rebounding off the wall into the room (bloodSpray also feeds StainQueue).
  ctx.fx?.bloodSpray?.(_wallOff, normal, 0.55 + t * 0.45, false);
  ctx.fx?.bloodHit?.(_wallOff, normal, 1.3 + t * 1.0);
  // Note: bloodPuff offsets backward along `-dir`, so passing `_intoDir` places the puff cleanly in front of the wall.
  ctx.fx?.bloodPuff?.(_wallOff, _intoDir, 0.65 + t * 0.35, 0.9 + t * 0.55, 'blowout');

  ctx.audio?.play('stomp_impact', { position: wall, pitch: 0.78 - t * 0.08, pitchJitter: 0.04 });
  ctx.audio?.play('gib_squelch', { position: wall, volume: 0.55 + t * 0.3, pitchJitter: 0.1 });
  return size;
}

export interface ApplySplatOptions {
  severAt?: Partial<Record<GoreRegion, GoreRegion>>;
  limbHp?: Map<GoreRegion, number>;
  onHeadBurst?: () => void;
  onSevered?: (regions: readonly GoreRegion[]) => void;
}

/**
 * Applies the extra wall-splat damage (`outcome`) to `char` using the existing head-burst and sever APIs.
 * Never calls `gore.gib`. Severed limbs and split halves always bounce back off the wall along `normal`.
 */
export function applyWallSplatDamage(
  ctx: KickKillsCtx,
  char: CharacterInstance,
  wall: THREE.Vector3,
  normal: THREE.Vector3,
  speed: number,
  outcome: KickSplatGore,
  opts?: ApplySplatOptions,
): void {
  const g = ctx.gore;
  const hit = _splatHit;
  hit.amount = 100;
  hit.type = 'crush';
  hit.source = 'wallSplat';
  hit.force = Math.max(80, speed * 6);
  hit.point.copy(wall);
  hit.dir.copy(normal);
  hit.bone = 2;
  hit.region = 'chest';

  const tl = Math.hypot(normal.z, normal.x);
  if (tl > 1e-4) _tangent.set(-normal.z / tl, 0, normal.x / tl);
  else _tangent.set(1, 0, 0);

  const makeBounce = (lateralSign: number, scale: number): THREE.Vector3 => {
    const rebound = Math.min(9.5, Math.max(3.5, speed * 0.25)) * scale;
    const out = rebound * (0.85 + Math.random() * 0.35);
    const lat = lateralSign * rebound * (0.25 + Math.random() * 0.35);
    _bounce.set(
      normal.x * out + _tangent.x * lat,
      (1.4 + Math.random() * 2.2) * scale,
      normal.z * out + _tangent.z * lat,
    );
    return _bounce;
  };

  // 1. Head burst first (so a same-frame waist split detaches a headless upper torso cleanly).
  if (outcome.head && !char.severed.has('head') && !g.headGoing?.(char)) {
    opts?.onHeadBurst?.();
    hit.region = 'head';
    hit.dir.copy(normal);
    g.headshot(char, hit, undefined, 'burst');
  }

  // 2. Whole-body waist split (replaces limbs at >= 28 m/s, 15% chance) OR 1-2 remaining limbs bouncing off the wall.
  if (outcome.split && !char.severed.has('abdomen')) {
    const v = makeBounce(Math.random() < 0.5 ? -1 : 1, 0.65);
    hit.region = 'abdomen';
    hit.bone = 1;
    hit.dir.copy(v).normalize();
    const cut = g.sever(char, 'abdomen', hit, v);
    if (cut) {
      if (opts?.limbHp) for (const r of cut.regions) opts.limbHp.delete(r);
      opts?.onSevered?.(cut.regions);
      if (cut.limb && g.holdPart) g.holdPart(cut.limb, null, v);
      ctx.audio?.play('limb_sever', { position: cut.stump, pitchJitter: 0.08 });
      ctx.fx?.bloodJet?.(cut.stump, normal, 1);
    }
    return;
  }

  if (outcome.limbs !== 0) {
    const regions = limbsOf(outcome.limbs, _splatLimbs);
    for (let i = 0; i < regions.length; i++) {
      const region = regions[i]!;
      if (char.severed.has(region)) continue;
      if (opts?.limbHp && !opts.limbHp.has(region)) continue;
      const sign = regions.length > 1 ? (i === 0 ? -1 : 1) : (Math.random() < 0.5 ? -1 : 1);
      const v = makeBounce(sign, 1.0);
      hit.region = region;
      hit.dir.copy(v).normalize();
      const target = opts?.severAt?.[region] ?? region;
      const cut = g.sever(char, target, hit, v);
      if (!cut) continue;
      if (opts?.limbHp) for (const r of cut.regions) opts.limbHp.delete(r);
      opts?.onSevered?.(cut.regions);
      if (cut.limb && g.holdPart) g.holdPart(cut.limb, null, v);
      ctx.audio?.play('limb_sever', { position: cut.stump, pitchJitter: 0.08 });
      ctx.fx?.bloodJet?.(cut.stump, normal, 1);
    }
  }
}

interface Watch {
  char: CharacterInstance | null;
  uid: number;
  severAt?: Partial<Record<GoreRegion, GoreRegion>>;
  left: number;
  age: number;
  trail: number;
  hasPrev: boolean;
  hasVel: boolean;
  readonly prev: THREE.Vector3;
  readonly vel: THREE.Vector3;
}

interface RecentCorpse {
  uid: number;
  char: CharacterInstance | null;
  epoch: number;
  severAt?: Partial<Record<GoreRegion, GoreRegion>>;
}

/** What it did, for the tests and the probes. Counts only go up. */
export interface KickKillStats {
  watched: number;
  trails: number;
  splats: number;
  /** Always 0: wall splats never gib. Kept so existing probes/scripts checking it see 0. */
  gibs: number;
  lastSplatterSize: number;
  lastSplat: number;
}

export class KickKills {
  readonly stats: KickKillStats = { watched: 0, trails: 0, splats: 0, gibs: 0, lastSplatterSize: 0, lastSplat: 0 };
  private readonly slots: Watch[] = Array.from({ length: SLOTS }, () => ({
    char: null, uid: 0, severAt: undefined, left: 0, age: 0, trail: 0, hasPrev: false, hasVel: false,
    prev: new THREE.Vector3(), vel: new THREE.Vector3(),
  }));
  private readonly recent: RecentCorpse[] = Array.from({ length: RECENT }, () => ({ uid: 0, char: null, epoch: 0, severAt: undefined }));
  private recentAt = 0;
  private readonly here = new THREE.Vector3();
  private readonly step = new THREE.Vector3();
  private readonly into = new THREE.Vector3();
  private readonly ray: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

  constructor(private readonly ctx: KickKillsCtx) {}

  /** A body a flying kick just killed (gore has it): watched for its blood trail and its wall splat. */
  watch(char: CharacterInstance, uid = 0, severAt?: Partial<Record<GoreRegion, GoreRegion>>): void {
    let slot: Watch | null = null;
    let oldest = this.slots[0]!;
    for (const w of this.slots) {
      if (w.char === char) { slot = w; break; }
      if (!w.char && !slot) slot = w;
      if (w.left < oldest.left) oldest = w;
    }
    slot ??= oldest;
    if (slot.char && slot.char !== char) watched.delete(slot.char);
    slot.char = char;
    slot.uid = uid;
    slot.severAt = severAt;
    slot.left = WATCH;
    slot.age = 0;
    slot.trail = 0;
    slot.hasPrev = false;
    slot.hasVel = false;
    if (this.ctx.gore.centerOf?.(char, this.here)) {
      slot.prev.copy(this.here);
      slot.hasPrev = true;
    }
    watched.add(char);
    splatted.delete(char);
    if (uid > 0) this.remember(uid, char, severAt);
    this.stats.watched++;
  }

  /** Whether this body is watched now. */
  watches(char: CharacterInstance): boolean {
    for (const w of this.slots) if (w.char === char) return true;
    return false;
  }

  clear(): void {
    for (const w of this.slots) {
      if (w.char) splatted.delete(w.char);
      this.end(w);
    }
    for (const r of this.recent) {
      if (r.char) splatted.delete(r.char);
      r.uid = 0;
      r.char = null;
      r.severAt = undefined;
    }
    this.recentAt = 0;
  }

  /** One frame of world time. */
  tick(dt: number): void {
    if (dt <= 0) return;
    const guest = this.ctx.coop ? isGuest(this.ctx as Pick<Ctx, 'coop'>) : false;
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
      if (!w.hasVel && length <= 1e-4) {
        w.prev.copy(here);
        continue;
      }
      step.divideScalar(dt);
      if (w.hasVel) w.vel.lerp(step, VEL_SMOOTH);
      else w.vel.copy(step);
      w.hasVel = true;
      const speed = w.vel.length();
      // Co-op guest waits for the host's authoritative `ksplat` instead of rolling locally.
      if (!guest && this.wall(w, Math.max(length, speed * dt))) continue;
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

  /**
   * Co-op guest: applies the host's exact wall splat outcome on this screen's copy of corpse `uid`.
   * Always paints the wall splatter even if the body was already recycled.
   */
  applyRemote(uid: number, point: THREE.Vector3, normal: THREE.Vector3, speed: number, outcome: KickSplatGore): void {
    let char: CharacterInstance | null = null;
    let severAt: Partial<Record<GoreRegion, GoreRegion>> | undefined;
    for (const w of this.slots) {
      if (w.char && w.uid === uid) {
        char = w.char;
        severAt = w.severAt;
        this.end(w);
        break;
      }
    }
    if (!char) {
      for (const r of this.recent) {
        if (r.uid === uid && r.char && epochOf(r.char) === r.epoch) {
          char = r.char;
          severAt = r.severAt;
          break;
        }
      }
    }
    if (char) {
      this.doSplat(char, point, normal, speed, outcome, severAt);
    } else {
      const size = paintWallSplatter(this.ctx, point, normal, speed);
      this.stats.splats++;
      this.stats.lastSplatterSize = size;
      this.stats.lastSplat = packSplatGore(outcome);
    }
  }

  private remember(uid: number, char: CharacterInstance, severAt?: Partial<Record<GoreRegion, GoreRegion>>): void {
    for (const r of this.recent) {
      if (r.uid === uid) {
        r.char = char;
        r.epoch = epochOf(char);
        r.severAt = severAt;
        return;
      }
    }
    const r = this.recent[this.recentAt]!;
    this.recentAt = (this.recentAt + 1) % RECENT;
    r.uid = uid;
    r.char = char;
    r.epoch = epochOf(char);
    r.severAt = severAt;
  }

  private end(w: Watch): void {
    if (w.char) watched.delete(w.char);
    w.char = null;
    w.uid = 0;
    w.severAt = undefined;
  }

  /** The wall test, along the flat part of the motion from last frame's spot (plus high-speed ground slams for flying-knee kills). True when it splatted him. */
  private wall(w: Watch, step: number): boolean {
    const physics = this.ctx.physics;
    if (!physics?.raycastInto || !DevFlags.gibbing) return false;
    const flat = Math.hypot(w.vel.x, w.vel.z);
    const speed = w.vel.length();
    if (speed < SPLAT.minSpeed) return false;
    const ray = this.ray;
    let intoSpeed = 0;
    let hit = false;
    if (flat >= SPLAT.minSpeed) {
      const dir = this.into.set(w.vel.x / flat, 0, w.vel.z / flat);
      if (physics.raycastInto(w.prev, dir, step + REACH, CG.World, ray) && Math.abs(ray.normal.y) < SPLAT.wallNormalY) {
        intoSpeed = -(dir.x * ray.normal.x + dir.z * ray.normal.z) * flat;
        if (intoSpeed >= SPLAT.minSpeed) hit = true;
      }
    }
    // High-speed flying-knee kills also splat on their first hard ground slam (host-authoritative `ksplat` to guests).
    if (!hit && speed >= 40 && w.age >= 0.08 && w.vel.y <= 0.5) {
      const dir3 = this.into.copy(w.vel).divideScalar(speed);
      if (w.vel.y < -0.5 && physics.raycastInto(w.prev, dir3, step + REACH, CG.World, ray) && ray.normal.y >= SPLAT.wallNormalY) {
        intoSpeed = speed;
        hit = true;
      } else {
        this.into.set(0, -1, 0);
        if (physics.raycastInto(this.here, this.into, 0.6, CG.World, ray) && ray.normal.y >= SPLAT.wallNormalY) {
          intoSpeed = speed;
          hit = true;
        }
      }
    }
    if (!hit) return false;
    const objects = this.ctx.world?.objects;
    if (objects?.isBreakableGlass?.(ray.collider)) {
      objects.shatterGlass?.(ray.collider, ray.point, 'ragdoll_glass', 0.75);
      return false;
    }
    const char = w.char!;
    const uid = w.uid;
    const severAt = w.severAt;
    this.end(w);
    const state = readSplatBodyState(char, this.ctx.gore, ray.point, ray.normal, true);
    const rnd = uid > 0 ? kickGoreRoll(uid ^ 0x51a7) : Math.random;
    const outcome = rollSplatGore(intoSpeed, state, rnd);
    this.doSplat(char, ray.point, ray.normal, intoSpeed, outcome, severAt);
    if (uid > 0) {
      this.ctx.events?.emit('kick:splat', {
        uid, point: ray.point, normal: ray.normal, speed: intoSpeed, splat: packSplatGore(outcome),
      });
    }
    return true;
  }

  private doSplat(
    char: CharacterInstance,
    wall: THREE.Vector3,
    normal: THREE.Vector3,
    speed: number,
    outcome: KickSplatGore,
    severAt?: Partial<Record<GoreRegion, GoreRegion>>,
  ): void {
    splatted.set(char, epochOf(char));
    this.ctx.fx?.kneeTrailStop?.(char);
    const size = paintWallSplatter(this.ctx, wall, normal, speed);
    this.ctx.gore.markWallSplat?.(char);
    applyWallSplatDamage(this.ctx, char, wall, normal, speed, outcome, { severAt });
    this.stats.splats++;
    this.stats.lastSplatterSize = size;
    this.stats.lastSplat = packSplatGore(outcome);
  }
}
