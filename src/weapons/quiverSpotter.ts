/**
 * Spotter paint (`quiverSpotter`): painted enemies and vehicles stay outlined through walls for `QUIVER_MODS.spotter.seconds`
 * (5 s) and take +25% damage (`QUIVER_MODS.spotter.bonus`) from every source, local or teammate.
 *
 * Pooled fixed-capacity table; zero allocations on the per-frame update or damage-lookup hot path.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import type { EnemyInstance, MissileTarget } from '../core/gameplay';
import { QUIVER_MODS } from './quiverMods';

interface SpotSlot {
  target: MissileTarget | null;
  uid: number;
  until: number;
}

const MAX_SPOTTED = QUIVER_MODS.spotter.max;
const slots: SpotSlot[] = Array.from({ length: MAX_SPOTTED }, () => ({ target: null, uid: 0, until: -Infinity }));
const meshes: THREE.Object3D[] = [];
/** Tactical amber-orange silhouette through walls so teammates and the shooter spot painted targets at a glance. */
const SPOT_COLOR = 0xff8c28;

function uidOf(target: MissileTarget | { uid?: number } | null | undefined): number {
  const u = (target as { uid?: number } | null | undefined)?.uid;
  return typeof u === 'number' && u > 0 ? u : 0;
}

function meshOf(target: MissileTarget): THREE.Object3D | null {
  const e = target as Partial<EnemyInstance> & { root?: THREE.Object3D };
  if (e.char?.mesh) return e.char.mesh;
  if (e.root) return e.root;
  return null;
}

/**
 * Marks `target` as Spotter-painted for `QUIVER_MODS.spotter.seconds` starting at `now`.
 * When `broadcast` is true and `ctx` is connected to co-op, tells teammates so they outline the same target and the host
 * applies the +25% damage bonus to every source.
 */
export function spotterMark(target: MissileTarget, now: number, ctx?: Ctx, broadcast = true): void {
  if (!target.alive) return;
  const uid = uidOf(target);
  const until = now + QUIVER_MODS.spotter.seconds;
  let freeIdx = -1;
  let oldestIdx = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (s.target === target || (uid > 0 && s.uid === uid)) {
      s.target = target;
      s.uid = uid;
      s.until = Math.max(s.until, until);
      if (broadcast && uid > 0 && ctx) notifyCoop(ctx, uid);
      return;
    }
    if (freeIdx < 0 && (!s.target || !s.target.alive || now >= s.until)) freeIdx = i;
    if (s.until < slots[oldestIdx]!.until) oldestIdx = i;
  }
  const slot = slots[freeIdx >= 0 ? freeIdx : oldestIdx]!;
  slot.target = target;
  slot.uid = uid;
  slot.until = until;
  if (broadcast && uid > 0 && ctx) notifyCoop(ctx, uid);
}

/** Co-op receiver: a teammate painted enemy `uid`. Finds it locally and marks it without re-broadcasting. */
export function spotterMarkUid(ctx: Ctx, uid: number, now: number): boolean {
  if (uid <= 0) return false;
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
  // Keep uid marked even if the entity is a vehicle/extra not in `enemies.alive`, so host damage still applies.
  const until = now + QUIVER_MODS.spotter.seconds;
  let freeIdx = -1;
  let oldestIdx = 0;
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (s.uid === uid) {
      s.until = Math.max(s.until, until);
      return true;
    }
    if (freeIdx < 0 && (!s.target || now >= s.until)) freeIdx = i;
    if (s.until < slots[oldestIdx]!.until) oldestIdx = i;
  }
  const slot = slots[freeIdx >= 0 ? freeIdx : oldestIdx]!;
  slot.target = null;
  slot.uid = uid;
  slot.until = until;
  return true;
}

function notifyCoop(ctx: Ctx, uid: number): void {
  const world = ctx.coop?.world as { spotted?: (uid: number) => void } | undefined;
  world?.spotted?.(uid);
}

/** Returns `1 + QUIVER_MODS.spotter.bonus` (1.25) while `target` is Spotter-painted at `now`, else `1`. */
export function spotterMultiplier(target: MissileTarget | { uid?: number } | null | undefined, now: number): number {
  if (!target) return 1;
  const uid = uidOf(target);
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    if (now >= s.until) continue;
    if (s.target === target || (uid > 0 && s.uid === uid)) return 1 + QUIVER_MODS.spotter.bonus;
  }
  return 1;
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
      s.target = null;
      s.uid = 0;
      s.until = -Infinity;
      continue;
    }
    if (s.target) {
      if (!s.target.alive) {
        s.target = null;
        s.uid = 0;
        s.until = -Infinity;
        continue;
      }
      const mesh = meshOf(s.target);
      if (mesh) meshes.push(mesh);
    }
  }
  if (meshes.length > 0) ctx.render?.highlight?.(meshes, SPOT_COLOR, 0.88, 0.22);
}

/** Clears every active spotter mark (match/stage reset). */
export function spotterReset(): void {
  for (let i = 0; i < MAX_SPOTTED; i++) {
    const s = slots[i]!;
    s.target = null;
    s.uid = 0;
    s.until = -Infinity;
  }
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
