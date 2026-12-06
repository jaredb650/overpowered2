/**
 * Katana guard ricochet & explosive deflection math (zero-allocation hot path).
 *
 * Ordinary blocked bullets roll `KATANA_RICOCHET.ricochetChance` (50%) to ricochet instead of being sliced in half.
 * Ricochets and deflected non-tank explosives roll `KATANA_RICOCHET.ricochetAimChance` (35%) to fly straight at an
 * eligible live enemy in line of sight (preferring enemies in front of the player); otherwise they fly in a random
 * direction in the forward hemisphere away from the player and clear of allies. Tank shells always return straight at
 * the tank that fired them.
 */
import * as THREE from 'three';
import { CG, type Ctx, type PhysicsSystem, type RayHit } from '../../core/contracts';
import type { EnemyInstance, MissileTarget } from '../../core/gameplay';
import { rand } from '../../core/math';
import { KATANA_RICOCHET } from './data';
import { viewUp } from './deflect';

const _up = new THREE.Vector3();
const _right = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _rayHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

const _queryList: EnemyInstance[] = [];
const _frontPool: EnemyInstance[] = [];
const _otherPool: EnemyInstance[] = [];

export interface RicochetOutcome {
  aimed: boolean;
  target: EnemyInstance | null;
}

const _outcome: RicochetOutcome = { aimed: false, target: null };

function raycastWorld(physics: PhysicsSystem, origin: THREE.Vector3, dir: THREE.Vector3, dist: number): boolean {
  if (typeof physics.raycastInto === 'function') {
    return physics.raycastInto(origin, dir, dist, CG.World, _rayHit);
  }
  return physics.raycast(origin, dir, dist, CG.World) !== null;
}

/** 50/50 roll on an ordinary katana guard block: true = ricochet, false = slice in half. */
export function rollBlockRicochet(): boolean {
  return Math.random() < KATANA_RICOCHET.ricochetChance;
}

/** 35/65 roll on a ricochet or deflected non-tank explosive: true = aim at an eligible enemy, false = random direction. */
export function rollAimedRicochet(): boolean {
  return Math.random() < KATANA_RICOCHET.ricochetAimChance;
}

/**
 * Picks an eligible live enemy within `KATANA_RICOCHET.aimRange` in clear line of sight from `from`, preferring
 * enemies in front of `forward`. Writes the normalized aim direction to `outDir` and returns the enemy, or null if
 * none qualifies.
 */
export function pickRicochetTarget(
  ctx: Ctx,
  from: THREE.Vector3,
  forward: THREE.Vector3,
  outDir: THREE.Vector3,
): EnemyInstance | null {
  _queryList.length = 0;
  _frontPool.length = 0;
  _otherPool.length = 0;

  const n = ctx.enemies.query(from, KATANA_RICOCHET.aimRange, _queryList) || 0;
  const maxR = KATANA_RICOCHET.aimRange;

  for (let i = 0; i < n; i++) {
    const e = _queryList[i]!;
    if (!e.alive) continue;
    _to.subVectors(e.center, from);
    const dist = _to.length();
    if (dist < 0.25 || dist > maxR) continue;
    _dir.copy(_to).multiplyScalar(1 / dist);
    const fwdDot = _dir.dot(forward);
    // Avoid shooting straight back through the player's own camera.
    if (fwdDot <= -0.7) continue;
    const losDist = dist - 0.15;
    if (losDist > 0.1 && raycastWorld(ctx.physics, from, _dir, losDist)) continue;
    if (fwdDot > 0) _frontPool.push(e);
    else _otherPool.push(e);
  }

  const pool = _frontPool.length > 0 ? _frontPool : _otherPool;
  let picked: EnemyInstance | null = null;
  if (pool.length > 0) {
    picked = pool[Math.floor(Math.random() * pool.length)]!;
    outDir.subVectors(picked.center, from).normalize();
  }

  // Clear scratch lists so dead enemies are never retained.
  _queryList.length = 0;
  _frontPool.length = 0;
  _otherPool.length = 0;
  return picked;
}

/** True when a ray from `from` along `dir` would pass too close to a live squad ally, heavy ally, or co-op teammate. */
function hitsAlly(ctx: Ctx, from: THREE.Vector3, dir: THREE.Vector3): boolean {
  const clear2 = KATANA_RICOCHET.allyClearance * KATANA_RICOCHET.allyClearance;
  const allies = ctx.allies?.allies;
  if (allies && allies.length > 0) {
    for (let i = 0; i < allies.length; i++) {
      const a = allies[i]!;
      if (!a.alive) continue;
      _to.subVectors(a.center, from);
      const proj = _to.dot(dir);
      if (proj <= 0 || proj > 60) continue;
      if (_to.lengthSq() - proj * proj < clear2) return true;
    }
  }
  if (ctx.allies?.shootableProvider?.(from, dir, 60)) return true;
  const remotes = ctx.coop?.remotes;
  if (remotes && remotes.size > 0) {
    for (const remote of remotes.values()) {
      const eye = remote.eye;
      if (!eye) continue;
      _to.subVectors(eye, from);
      const proj = _to.dot(dir);
      if (proj <= 0 || proj > 60) continue;
      if (_to.lengthSq() - proj * proj < clear2) return true;
    }
  }
  return false;
}

/**
 * Picks a random unit vector in the hemisphere facing away from the player (`dot(outDir, forward) >= minForwardDot`)
 * and avoiding allies/teammates. Writes to `outDir`.
 */
export function randomAwayDirection(
  ctx: Ctx,
  from: THREE.Vector3,
  forward: THREE.Vector3,
  outDir: THREE.Vector3,
): THREE.Vector3 {
  viewUp(forward, _up);
  _right.crossVectors(forward, _up).normalize();

  for (let attempt = 0; attempt < KATANA_RICOCHET.randomAttempts; attempt++) {
    const z = rand(KATANA_RICOCHET.minForwardDot, 1);
    const r = Math.sqrt(Math.max(0, 1 - z * z));
    const phi = rand(0, Math.PI * 2);
    outDir
      .set(0, 0, 0)
      .addScaledVector(forward, z)
      .addScaledVector(_right, r * Math.cos(phi))
      .addScaledVector(_up, r * Math.sin(phi))
      .normalize();
    if (!hitsAlly(ctx, from, outDir)) return outDir;
  }

  // Fallback if every sampled ray crossed an ally: send safely up and forward over their heads.
  return outDir.copy(forward).multiplyScalar(0.35).addScaledVector(_up, 0.93).normalize();
}

/**
 * Rolls aimed vs random ricochet direction and writes the resulting unit vector to `outDir`.
 * Returns a reused scratch object `{ aimed, target }` (read immediately; never stored).
 */
export function resolveRicochetDirection(
  ctx: Ctx,
  from: THREE.Vector3,
  forward: THREE.Vector3,
  outDir: THREE.Vector3,
): Readonly<RicochetOutcome> {
  if (rollAimedRicochet()) {
    const target = pickRicochetTarget(ctx, from, forward, outDir);
    if (target) {
      _outcome.aimed = true;
      _outcome.target = target;
      return _outcome;
    }
  }
  randomAwayDirection(ctx, from, forward, outDir);
  _outcome.aimed = false;
  _outcome.target = null;
  return _outcome;
}

/**
 * Computes the return direction from `from` straight back at the tank that fired the shell (or its firing origin if
 * no live shooter reference is present). Writes to `outDir` and returns true if aimed at the shooter/origin.
 */
export function tankShellReturnDirection(
  from: THREE.Vector3,
  shooter: MissileTarget | null,
  fallbackOrigin: THREE.Vector3 | null,
  forward: THREE.Vector3,
  outDir: THREE.Vector3,
): boolean {
  if (shooter && shooter.alive) {
    _aim.copy(shooter.center);
    _aim.y += shooter.aimLift ?? 0;
    outDir.subVectors(_aim, from);
    if (outDir.lengthSq() > 1e-6) {
      outDir.normalize();
      return true;
    }
  }
  if (fallbackOrigin) {
    outDir.subVectors(fallbackOrigin, from);
    if (outDir.lengthSq() > 1e-6) {
      outDir.normalize();
      return true;
    }
  }
  outDir.copy(forward).normalize();
  return false;
}
