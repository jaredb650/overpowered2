/**
 * Spotter paint (`quiverSpotter`): painted enemies and vehicles stay outlined through walls for `QUIVER_MODS.spotter.seconds`
 * (5 s) and take +25% damage (`QUIVER_MODS.spotter.bonus`) from every source, local or teammate.
 *
 * Pooled fixed-capacity table; zero allocations on the per-frame update or damage-lookup hot path.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance, MissileTarget } from '../core/gameplay';
import { TUNING } from './data';
import { QUIVER_MODS, isEnemyTarget } from './quiverMods';

/**
 * Enemies and vehicles count their uids separately (both from 1), so a mark is an id and a kind: `ENEMY` for an enemy soldier
 * (`enemies.alive`), `VEHICLE` for anything `vehicles.paintable` lists (a vehicle, a jet, a site).
 */
export const SPOT_ENEMY = 0;
export const SPOT_VEHICLE = 1;
export type SpotKind = typeof SPOT_ENEMY | typeof SPOT_VEHICLE;

interface SpotSlot {
  target: MissileTarget | null;
  uid: number;
  kind: SpotKind;
  until: number;
  /** The `until` last told to the other players: the mark is told again only when that is about to run out. */
  sentUntil: number;
}

const MAX_SPOTTED = QUIVER_MODS.spotter.max;
/** Seconds before the others' copy of a mark runs out that a re-mark tells them again. Sooner, it is not sent. */
const RESEND = 1.5;
const slots: SpotSlot[] = Array.from({ length: MAX_SPOTTED }, () => ({ target: null, uid: 0, kind: SPOT_ENEMY as SpotKind, until: -Infinity, sentUntil: -Infinity }));
const meshes: THREE.Object3D[] = [];
const _hulls: MissileTarget[] = [];
/** Tactical amber-orange silhouette through walls so teammates and the shooter spot painted targets at a glance. */
const SPOT_COLOR = 0xff8c28;

function uidOf(target: MissileTarget | { uid?: number } | null | undefined): number {
  const u = (target as { uid?: number } | null | undefined)?.uid;
  return typeof u === 'number' && u > 0 ? u : 0;
}

/** The kind of a target: an enemy soldier, or one of `vehicles.paintable`. */
export function spotKind(target: MissileTarget | { uid?: number } | null | undefined): SpotKind {
  return isEnemyTarget(target as MissileTarget | null | undefined) ? SPOT_ENEMY : SPOT_VEHICLE;
}

function meshOf(target: MissileTarget): THREE.Object3D | null {
  const e = target as Partial<EnemyInstance> & { root?: THREE.Object3D };
  if (e.char?.mesh) return e.char.mesh;
  if (e.root) return e.root;
  return null;
}

function same(s: SpotSlot, target: MissileTarget | null, uid: number, kind: SpotKind): boolean {
  return (target !== null && s.target === target) || (uid > 0 && s.uid === uid && s.kind === kind);
}

/**
 * Marks `target` as Spotter-painted for `QUIVER_MODS.spotter.seconds` starting at `now`.
 * When `broadcast` is true and `ctx` is connected to co-op, tells teammates so they outline the same target and the host
 * applies the +25% damage bonus to every source. A mark already told is told again only when the others' copy is within
 * `RESEND` s of running out, so a held micro pod re-marking every shot does not flood the loop allowance.
 */
export function spotterMark(target: MissileTarget, now: number, ctx?: Ctx, broadcast = true): void {
  if (!target.alive) return;
  const uid = uidOf(target);
  const kind = spotKind(target);
  const until = now + QUIVER_MODS.spotter.seconds;
  let freeIdx = -1;
  let oldestIdx = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (same(s, target, uid, kind) && now < s.until) {
      s.target = target;
      s.uid = uid;
      s.kind = kind;
      s.until = Math.max(s.until, until);
      if (broadcast && uid > 0 && ctx && s.sentUntil - now < RESEND) {
        s.sentUntil = s.until;
        notifyCoop(ctx, uid, kind);
      }
      return;
    }
    if (freeIdx < 0 && (!s.target || !s.target.alive || now >= s.until)) freeIdx = i;
    if (s.until < slots[oldestIdx]!.until) oldestIdx = i;
  }
  const slot = slots[freeIdx >= 0 ? freeIdx : oldestIdx]!;
  slot.target = target;
  slot.uid = uid;
  slot.kind = kind;
  slot.until = until;
  slot.sentUntil = -Infinity;
  if (broadcast && uid > 0 && ctx) {
    slot.sentUntil = until;
    notifyCoop(ctx, uid, kind);
  }
}

/** Co-op receiver: a teammate painted `uid` of `kind`. Finds it locally and marks it without re-broadcasting. */
export function spotterMarkUid(ctx: Ctx, uid: number, now: number, kind: SpotKind = SPOT_ENEMY): boolean {
  if (uid <= 0) return false;
  if (kind === SPOT_ENEMY) {
    const alive = ctx.enemies?.alive;
    if (alive) {
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (e.uid === uid && e.alive) {
          spotterMark(e, now, undefined, false);
          return true;
        }
      }
    }
  } else {
    const v = ctx.enemies?.vehicles;
    if (v && typeof v.paintable === 'function') {
      const n = v.paintable(_hulls);
      let found: MissileTarget | null = null;
      for (let i = 0; i < n; i++) {
        const h = _hulls[i]!;
        if (h.alive && uidOf(h) === uid && !isEnemyTarget(h)) { found = h; break; }
      }
      _hulls.length = 0;
      if (found) {
        spotterMark(found, now, undefined, false);
        return true;
      }
    }
  }
  // Keep the uid marked even if this screen has no such target yet, so the host's damage still applies when it turns up.
  const until = now + QUIVER_MODS.spotter.seconds;
  let freeIdx = -1;
  let oldestIdx = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (s.uid === uid && s.kind === kind) {
      s.until = Math.max(s.until, until);
      return true;
    }
    if (freeIdx < 0 && (!s.target || now >= s.until)) freeIdx = i;
    if (s.until < slots[oldestIdx]!.until) oldestIdx = i;
  }
  const slot = slots[freeIdx >= 0 ? freeIdx : oldestIdx]!;
  slot.target = null;
  slot.uid = uid;
  slot.kind = kind;
  slot.until = until;
  slot.sentUntil = -Infinity;
  return true;
}

function notifyCoop(ctx: Ctx, uid: number, kind: SpotKind): void {
  const world = ctx.coop?.world as { spotted?: (uid: number, vehicle?: boolean) => void } | undefined;
  world?.spotted?.(uid, kind === SPOT_VEHICLE);
}

/**
 * Returns `1 + QUIVER_MODS.spotter.bonus` (1.25) while `target` is Spotter-painted at `now`, else `1`. `kind` defaults to the
 * target's own (`spotKind`): an enemy's uid never matches a vehicle's mark of the same number.
 */
export function spotterMultiplier(
  target: MissileTarget | { uid?: number } | null | undefined, now: number, kind: SpotKind = spotKind(target),
): number {
  if (!target) return 1;
  const uid = uidOf(target);
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (now >= s.until) continue;
    if (same(s, target as MissileTarget, uid, kind)) return 1 + QUIVER_MODS.spotter.bonus;
  }
  return 1;
}

/**
 * A hit of `amount` on a target whose Spotter multiplier is `mult`. On a boss the bonus never carries a hit past the cap
 * an instakill is turned into (`bossHit`, `TUNING.autocannon.bossDamage`): a capped instakill stays capped, and a hit already
 * at or past the cap is not raised.
 */
export function spottedAmount(amount: number, mult: number, boss: boolean): number {
  if (mult <= 1) return amount;
  const raised = amount * mult;
  if (!boss) return raised;
  const cap = TUNING.autocannon.bossDamage;
  return amount >= cap ? amount : Math.min(raised, cap);
}

/** True when `target` is actively Spotter-painted at `now`. */
export function isSpotted(target: MissileTarget | { uid?: number } | null | undefined, now: number): boolean {
  return spotterMultiplier(target, now) > 1;
}

/** Per-frame update: expires finished marks and highlights live spotted targets through walls. */
export function spotterUpdate(ctx: Ctx): void {
  const now = ctx.time.elapsed;
  meshes.length = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (s.until <= now) {
      clearSlot(s);
      continue;
    }
    if (s.target) {
      if (!s.target.alive) {
        clearSlot(s);
        continue;
      }
      const mesh = meshOf(s.target);
      if (mesh) meshes.push(mesh);
    }
  }
  if (meshes.length > 0) ctx.render?.highlight?.(meshes, SPOT_COLOR, 0.88, 0.22);
}

function clearSlot(s: SpotSlot): void {
  s.target = null;
  s.uid = 0;
  s.kind = SPOT_ENEMY;
  s.until = -Infinity;
  s.sentUntil = -Infinity;
}

/** Clears every active spotter mark (match/stage reset). */
export function spotterReset(): void {
  for (let i = 0; i < MAX_SPOTTED; i++) clearSlot(slots[i]!);
  meshes.length = 0;
}

/** Count of currently active spotter marks, for tests and diagnostics. */
export function spotterCount(now: number): number {
  let n = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (s.until > now && (!s.target || s.target.alive)) n++;
  }
  return n;
}
