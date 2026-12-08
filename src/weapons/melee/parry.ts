/**
 * Katana click-in-guard parry state machine and aimbot return-to-shooter targeting (zero-allocation hot path).
 *
 * Kept self-contained so `Melee.ts` only holds a single `tryParryClick()` hook inside `case 'guard'` and `guard()`
 * reads `this.parry.active`. Raising the guard alone is always an ordinary block; tapping left click while holding
 * right click opens a `KATANA_PARRY.parryWindow` window and immediately sweeps incoming projectiles within
 * `KATANA_PARRY.parryLookahead` seconds. Every parried shot flies straight back at the shooter that fired it.
 */
import * as THREE from 'three';
import { CG, type Ctx, type PhysicsSystem, type RayHit } from '../../core/contracts';
import type { EnemyInstance, MissileTarget } from '../../core/gameplay';
import { ENERGY, KATANA_PARRY } from './data';
import { CUT } from './deflect';

const _chest = new THREE.Vector3();
const _head = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _queryList: EnemyInstance[] = [];

function raycastWorld(physics: PhysicsSystem, origin: THREE.Vector3, dir: THREE.Vector3, dist: number): boolean {
  if (dist <= 0.1) return false;
  if (typeof physics.raycastInto === 'function') {
    return physics.raycastInto(origin, dir, dist, CG.World, _rayHit);
  }
  return physics.raycast(origin, dir, dist, CG.World) !== null;
}

function hasClearWorldLine(ctx: Ctx, from: THREE.Vector3, to: THREE.Vector3): boolean {
  _to.subVectors(to, from);
  const dist = _to.length();
  if (dist < 0.25) return true;
  _dir.copy(_to).multiplyScalar(1 / dist);
  return !raycastWorld(ctx.physics, from, _dir, dist - 0.25);
}

function isHumanoidEnemy(target: MissileTarget): target is EnemyInstance {
  const char = (target as Partial<EnemyInstance>).char;
  return !!char && Array.isArray(char.rig?.bones);
}

/** Finds the closest live enemy within `KATANA_PARRY.originMatchRadius` of a shot origin (used when only `from` is known). */
function matchEnemyAtOrigin(ctx: Ctx, origin: THREE.Vector3): EnemyInstance | null {
  _queryList.length = 0;
  const n = ctx.enemies.query(origin, KATANA_PARRY.originMatchRadius, _queryList) || 0;
  const maxD2 = KATANA_PARRY.originMatchRadius * KATANA_PARRY.originMatchRadius;
  let best: EnemyInstance | null = null;
  let bestD2 = maxD2;
  for (let i = 0; i < n; i++) {
    const e = _queryList[i]!;
    if (!e.alive) continue;
    const d2 = e.center.distanceToSquared(origin);
    if (d2 <= bestD2) {
      bestD2 = d2;
      best = e;
    }
  }
  _queryList.length = 0;
  return best;
}

/**
 * Fallback target when the original shooter is dead or unavailable: nearest live enemy in front of the player within
 * `KATANA_PARRY.fallbackRange` metres (preferring enemies with clear world line of sight from `cut`).
 */
function pickFallbackFrontEnemy(ctx: Ctx, cut: THREE.Vector3, forward: THREE.Vector3): EnemyInstance | null {
  _queryList.length = 0;
  const maxR = KATANA_PARRY.fallbackRange;
  const n = ctx.enemies.query(cut, maxR, _queryList) || 0;
  let bestLos: EnemyInstance | null = null;
  let bestLosDist = Infinity;
  let bestAny: EnemyInstance | null = null;
  let bestAnyDist = Infinity;

  for (let i = 0; i < n; i++) {
    const e = _queryList[i]!;
    if (!e.alive) continue;
    _to.subVectors(e.center, cut);
    const dist = _to.length();
    if (dist < 0.2 || dist > maxR) continue;
    _dir.copy(_to).multiplyScalar(1 / dist);
    if (_dir.dot(forward) <= 0) continue;
    if (dist < bestAnyDist) {
      bestAnyDist = dist;
      bestAny = e;
    }
    if (dist < bestLosDist && !raycastWorld(ctx.physics, cut, _dir, dist - 0.25)) {
      bestLosDist = dist;
      bestLos = e;
    }
  }

  _queryList.length = 0;
  return bestLos ?? bestAny;
}

/**
 * Computes the aimbot return direction for a parried bullet leaving `cut`:
 * 1. Original live `shooter` (or nearest live enemy near `fromOrigin` when `shooter` was not carried across the wire).
 * 2. Else nearest live enemy in front within `KATANA_PARRY.fallbackRange` (40 m).
 * 3. Else straight along `forward` (the crosshair).
 *
 * For humanoid targets, aims at the chest, or the head with probability `KATANA_PARRY.parryHeadChance` (25%), and
 * falls back between chest and head if one line is obstructed by world geometry so any clear line lands.
 * Writes the unit vector into `outDir` and returns the resolved target (or null for crosshair fallback).
 */
export function resolveParryBulletAim(
  ctx: Ctx,
  cut: THREE.Vector3,
  forward: THREE.Vector3,
  shooter: MissileTarget | null | undefined,
  fromOrigin: THREE.Vector3 | null | undefined,
  headOf: (enemy: EnemyInstance, out: THREE.Vector3) => THREE.Vector3,
  outDir: THREE.Vector3,
): MissileTarget | null {
  let target: MissileTarget | null = shooter && shooter.alive ? shooter : null;
  if (!target && fromOrigin) target = matchEnemyAtOrigin(ctx, fromOrigin);
  if (!target) target = pickFallbackFrontEnemy(ctx, cut, forward);

  if (!target) {
    outDir.copy(forward).normalize();
    return null;
  }

  _chest.copy(target.center);
  _chest.y += target.aimLift ?? 0;

  if (!isHumanoidEnemy(target)) {
    // Vehicles and aircraft have hulls in CG.World, so aim directly at center + aimLift without rejecting on hull hit.
    outDir.subVectors(_chest, cut);
    if (outDir.lengthSq() > 1e-6) outDir.normalize();
    else outDir.copy(forward).normalize();
    return target;
  }

  headOf(target, _head);
  const wantHead = Math.random() < KATANA_PARRY.parryHeadChance;
  const primary = wantHead ? _head : _chest;
  const alternate = wantHead ? _chest : _head;

  let chosen = primary;
  if (!hasClearWorldLine(ctx, cut, primary) && hasClearWorldLine(ctx, cut, alternate)) {
    chosen = alternate;
  }

  outDir.subVectors(chosen, cut);
  if (outDir.lengthSq() > 1e-6) outDir.normalize();
  else outDir.copy(forward).normalize();
  return target;
}

/**
 * Resolves the homing return target and initial launch direction for a parried explosive or tank shell leaving `cut`.
 * Prefers the live shooter, else nearest live enemy near `spawnOrigin`, else nearest live enemy in front within
 * `KATANA_PARRY.fallbackRange`, else straight along `forward` with no homing target.
 */
export function resolveParryProjectileTarget(
  ctx: Ctx,
  cut: THREE.Vector3,
  forward: THREE.Vector3,
  shooter: MissileTarget | null | undefined,
  spawnOrigin: THREE.Vector3 | null | undefined,
  outDir: THREE.Vector3,
): MissileTarget | null {
  let target: MissileTarget | null = shooter && shooter.alive ? shooter : null;
  if (!target && spawnOrigin) target = matchEnemyAtOrigin(ctx, spawnOrigin);
  if (!target) target = pickFallbackFrontEnemy(ctx, cut, forward);

  if (target) {
    _chest.copy(target.center);
    _chest.y += target.aimLift ?? 0;
    outDir.subVectors(_chest, cut);
    if (outDir.lengthSq() > 1e-6) {
      outDir.normalize();
      return target;
    }
  }

  outDir.copy(forward).normalize();
  return null;
}

/** Minimal callback interface so `KatanaParry` does not import `Combat` directly (avoids circular cycles). */
export interface ParryLookaheadRunner {
  parryLookahead(seconds: number, energy: boolean): number;
}

/**
 * Per-player katana parry timing & anti-mash state. Driven strictly by `dt` (playerDt) — never wall-clock time.
 */
export class KatanaParry {
  private windowLeft = 0;
  private cooldownLeft = 0;
  private parriedInWindow = 0;
  private feedbackPending = false;
  /** True when the current parry window was opened by a quick-tap RMB outside guard (`parryWhiff` plays immediately on press when no lookahead hit occurs). */
  private quickMode = false;

  /** True while a parry window is open (either quick-tap RMB or click-in-guard LMB). */
  get active(): boolean {
    return this.windowLeft > 0;
  }

  /** True while locked out by a whiff cooldown. */
  get onCooldown(): boolean {
    return this.cooldownLeft > 0;
  }

  /** Number of shots parried during the current (or most recent) parry window. */
  get parriedCount(): number {
    return this.parriedInWindow;
  }

  /**
   * Advances the active parry window or whiff cooldown. Runs every frame on `playerDt`.
   * Returns true on the exact frame a quick-tap RMB parry window expires with zero parried shots and enters
   * `whiffCooldown` (`parryWhiff` is played immediately on RMB press when lookahead finds no shot).
   */
  update(dt: number, holdingAim = false): boolean {
    let quickWhiffed = false;
    if (this.windowLeft > 0) {
      this.windowLeft -= dt;
      if (this.windowLeft <= 0) {
        this.windowLeft = 0;
        if (this.parriedInWindow === 0 && !(this.quickMode && holdingAim)) {
          this.cooldownLeft = KATANA_PARRY.whiffCooldown;
          if (this.quickMode) quickWhiffed = true;
        }
        this.feedbackPending = false;
        this.quickMode = false;
      }
    } else if (this.cooldownLeft > 0) {
      this.cooldownLeft = Math.max(0, this.cooldownLeft - dt);
    }
    return quickWhiffed;
  }

  /**
   * Handles a fresh RMB press outside guard: immediately runs projectile lookahead and opens the tight quick-parry window
   * with zero input lag. Never triggers Instinct. When lookahead finds no hit (`parriedCount === 0`), the caller immediately
   * plays `parryWhiff` on frame 0; chain-parries with zero whiff cooldown whenever >= 1 shot is parried.
   */
  tryQuickParry(ctx: Ctx, runner: ParryLookaheadRunner, energy: boolean): boolean {
    const canOpen = this.cooldownLeft <= 0 && !(this.windowLeft > 0 && this.parriedInWindow === 0);
    if (!canOpen) return false;

    const prevParried = this.parriedInWindow;
    this.parriedInWindow = 0;
    this.feedbackPending = true;
    this.quickMode = true;
    const parried = runner.parryLookahead(KATANA_PARRY.parryLookahead, energy);
    this.windowLeft = KATANA_PARRY.parryWindow * (energy ? ENERGY.parry : 1);
    if (parried > 0) return true;

    // No immediate lookahead hit yet: keep the tight quick-parry window open for shots arriving shortly after the press.
    void prevParried;
    void ctx;
    return true;
  }

  /**
   * Called when a held RMB crosses `GUARD_HOLD_THRESHOLD` and transitions smoothly into full Guard + Instinct.
   * Closes any pending quick-parry window WITHOUT applying a whiff cooldown.
   */
  endQuickParryToGuard(): void {
    if (!this.quickMode) return;
    this.windowLeft = 0;
    this.feedbackPending = false;
    this.quickMode = false;
  }

  /**
   * Handles a left click while the katana guard (right click) is held (with the katana drawn).
   * Priority rule:
   * 1. Run immediate projectile lookahead (`KATANA_PARRY.parryLookahead`, 0.25 s) first; if at least one incoming
   *    shot is parried, keep the 0.2 s parry window open for follow-up shots and skip Instinct execution.
   * 2. Otherwise, if an Instinct execution target is highlighted (`ctx.weapons.instinctExec?.hasTarget`), trigger
   *    the Instinct homing execution immediately without opening a parry window.
   * 3. Otherwise, snap the guard blade and open the 0.2 s parry window as usual (whiff -> 0.4 s cooldown).
   * Returns true if a parry window is open after handling the click.
   */
  tryClick(ctx: Ctx, runner: ParryLookaheadRunner, energy: boolean): boolean {
    const canOpen = this.cooldownLeft <= 0 && !(this.windowLeft > 0 && this.parriedInWindow === 0);

    if (canOpen) {
      const prevParried = this.parriedInWindow;
      this.parriedInWindow = 0;
      this.feedbackPending = true;
      this.quickMode = false;
      const parried = runner.parryLookahead(KATANA_PARRY.parryLookahead, energy);
      if (parried > 0) {
        this.windowLeft = KATANA_PARRY.parryWindow * (energy ? ENERGY.parry : 1);
        return true;
      }
      this.parriedInWindow = prevParried;
      this.feedbackPending = false;
    }

    const instinct = ctx.weapons.instinctExec;
    if (instinct?.hasTarget && instinct.trigger()) {
      this.dropGuard();
      return false;
    }

    if (ctx.viewmodel.deflect) ctx.viewmodel.deflect(0, -CUT.below, -CUT.ahead, true);
    else ctx.viewmodel.swing('block', 0.16);

    if (!canOpen) return false;

    this.windowLeft = KATANA_PARRY.parryWindow * (energy ? ENERGY.parry : 1);
    this.parriedInWindow = 0;
    this.feedbackPending = true;
    this.quickMode = false;
    return true;
  }

  /**
   * Called each time a shot is parried by this click/window.
   * Returns true for the FIRST parried shot of the click so hit-stop, shake, flash, sparks and sound fire once per click.
   */
  consumeFeedback(): boolean {
    this.parriedInWindow++;
    if (!this.feedbackPending) return false;
    this.feedbackPending = false;
    return true;
  }

  /** Called when the player lowers the guard, switches weapon, or starts an attack. */
  dropGuard(): void {
    if (this.windowLeft > 0 && this.parriedInWindow === 0) {
      this.cooldownLeft = Math.max(this.cooldownLeft, KATANA_PARRY.whiffCooldown);
    }
    this.windowLeft = 0;
    this.feedbackPending = false;
    this.quickMode = false;
  }

  /** Full reset (respawn / level reload). */
  reset(): void {
    this.windowLeft = 0;
    this.cooldownLeft = 0;
    this.parriedInWindow = 0;
    this.feedbackPending = false;
    this.quickMode = false;
  }
}
